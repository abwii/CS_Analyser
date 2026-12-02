package admin

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Team struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Members []string `json:"members"`
}

type teamInput struct {
	Name    string   `json:"name"`
	Members []string `json:"members"`
}

type teamMembersInput struct {
	Members []string `json:"members"`
}

func NewListTeamsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rows, err := pool.Query(
			r.Context(),
			`SELECT t.id, t.name, COALESCE(array_agg(tm.steamid) FILTER (WHERE tm.steamid IS NOT NULL), '{}')
			 FROM teams t
			 LEFT JOIN team_members tm ON tm.team_id = t.id
			 GROUP BY t.id, t.name
			 ORDER BY t.name ASC`,
		)
		if err != nil {
			log.Printf("failed to query teams: %v", err)
			http.Error(w, "failed to load teams", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		teams := []Team{}
		for rows.Next() {
			var id int64
			var name string
			var steamids []int64
			if err := rows.Scan(&id, &name, &steamids); err != nil {
				log.Printf("failed to scan team: %v", err)
				http.Error(w, "failed to load teams", http.StatusInternalServerError)
				return
			}
			teams = append(teams, Team{ID: strconv.FormatInt(id, 10), Name: name, Members: steamidsToStrings(steamids)})
		}
		if err := rows.Err(); err != nil {
			log.Printf("failed to iterate teams: %v", err)
			http.Error(w, "failed to load teams", http.StatusInternalServerError)
			return
		}

		writeJSON(w, teams)
	}
}

func NewCreateTeamHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input teamInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if input.Name == "" {
			http.Error(w, "name is required", http.StatusBadRequest)
			return
		}
		steamids, err := parseSteamIDs(input.Members)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		ctx := r.Context()
		tx, err := pool.Begin(ctx)
		if err != nil {
			log.Printf("failed to begin transaction: %v", err)
			http.Error(w, "failed to create team", http.StatusInternalServerError)
			return
		}
		defer func() { _ = tx.Rollback(ctx) }()

		var id int64
		if err := tx.QueryRow(ctx, "INSERT INTO teams (name) VALUES ($1) RETURNING id", input.Name).Scan(&id); err != nil {
			log.Printf("failed to create team: %v", err)
			http.Error(w, "failed to create team", http.StatusInternalServerError)
			return
		}

		if err := insertTeamMembers(ctx, tx, id, steamids); err != nil {
			log.Printf("failed to add team members: %v", err)
			http.Error(w, "failed to create team", http.StatusInternalServerError)
			return
		}

		if err := tx.Commit(ctx); err != nil {
			log.Printf("failed to commit team creation: %v", err)
			http.Error(w, "failed to create team", http.StatusInternalServerError)
			return
		}

		w.WriteHeader(http.StatusCreated)
		writeJSON(w, Team{ID: strconv.FormatInt(id, 10), Name: input.Name, Members: input.Members})
	}
}

func NewUpdateTeamHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}

		var input teamInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if input.Name == "" {
			http.Error(w, "name is required", http.StatusBadRequest)
			return
		}

		row := pool.QueryRow(r.Context(), "UPDATE teams SET name = $1 WHERE id = $2 RETURNING id", input.Name, id)
		var updatedID int64
		if err := row.Scan(&updatedID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				http.Error(w, "team not found", http.StatusNotFound)
				return
			}
			log.Printf("failed to update team: %v", err)
			http.Error(w, "failed to update team", http.StatusInternalServerError)
			return
		}

		writeJSON(w, map[string]string{"id": strconv.FormatInt(updatedID, 10), "name": input.Name})
	}
}

func NewUpdateTeamMembersHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}

		var input teamMembersInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		steamids, err := parseSteamIDs(input.Members)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		ctx := r.Context()
		tx, err := pool.Begin(ctx)
		if err != nil {
			log.Printf("failed to begin transaction: %v", err)
			http.Error(w, "failed to update team roster", http.StatusInternalServerError)
			return
		}
		defer func() { _ = tx.Rollback(ctx) }()

		var exists bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM teams WHERE id = $1)", id).Scan(&exists); err != nil {
			log.Printf("failed to check team existence: %v", err)
			http.Error(w, "failed to update team roster", http.StatusInternalServerError)
			return
		}
		if !exists {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}

		if _, err := tx.Exec(ctx, "DELETE FROM team_members WHERE team_id = $1", id); err != nil {
			log.Printf("failed to clear team roster: %v", err)
			http.Error(w, "failed to update team roster", http.StatusInternalServerError)
			return
		}

		if err := insertTeamMembers(ctx, tx, id, steamids); err != nil {
			log.Printf("failed to add team members: %v", err)
			http.Error(w, "failed to update team roster", http.StatusInternalServerError)
			return
		}

		if err := tx.Commit(ctx); err != nil {
			log.Printf("failed to commit team roster update: %v", err)
			http.Error(w, "failed to update team roster", http.StatusInternalServerError)
			return
		}

		writeJSON(w, map[string]any{"id": strconv.FormatInt(id, 10), "members": input.Members})
	}
}

func NewDeleteTeamHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}

		tag, err := pool.Exec(r.Context(), "DELETE FROM teams WHERE id = $1", id)
		if err != nil {
			log.Printf("failed to delete team: %v", err)
			http.Error(w, "failed to delete team", http.StatusInternalServerError)
			return
		}
		if tag.RowsAffected() == 0 {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}

		w.WriteHeader(http.StatusNoContent)
	}
}

func parseSteamIDs(raw []string) ([]int64, error) {
	steamids := make([]int64, 0, len(raw))
	for _, s := range raw {
		id, err := strconv.ParseInt(s, 10, 64)
		if err != nil {
			return nil, errors.New("members must be numeric steamids")
		}
		steamids = append(steamids, id)
	}
	return steamids, nil
}

func insertTeamMembers(ctx context.Context, tx pgx.Tx, teamID int64, steamids []int64) error {
	for _, steamid := range steamids {
		if _, err := tx.Exec(ctx, "INSERT INTO team_members (team_id, steamid) VALUES ($1, $2)", teamID, steamid); err != nil {
			return err
		}
	}
	return nil
}

func steamidsToStrings(steamids []int64) []string {
	result := make([]string, len(steamids))
	for i, id := range steamids {
		result[i] = strconv.FormatInt(id, 10)
	}
	return result
}
