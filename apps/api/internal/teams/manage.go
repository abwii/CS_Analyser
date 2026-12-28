package teams

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const uniqueViolation = "23505"

type Team struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Members []string `json:"members"`
	// OwnerTeamID is the team that follows this one as an opponent.
	OwnerTeamID *string `json:"ownerTeamId"`
	// Role is what the viewer can do with the team.
	Role access.Role `json:"role"`
	// Example is a team anyone signed in can look at.
	Example bool `json:"example"`
}

type teamInput struct {
	Name        string   `json:"name"`
	Members     []string `json:"members"`
	OwnerTeamID *string  `json:"ownerTeamId"`
}

// NewListHandler lists the teams of the viewer and the opponents they follow,
// with the example team.
func NewListHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		rows, err := pool.Query(
			r.Context(),
			`SELECT t.id::text, t.name,
				coalesce((SELECT array_agg(steamid::text ORDER BY id) FROM team_members WHERE team_id = t.id), '{}'),
				t.owner_team_id::text, CASE WHEN $2 THEN 'captain' ELSE coalesce(own.role, 'visitor') END, space.example
			FROM teams t
			JOIN teams space ON space.id = coalesce(t.owner_team_id, t.id)
			LEFT JOIN team_members own ON own.team_id = space.id AND own.steamid = $1
			WHERE $2 OR own.role IS NOT NULL OR space.example
			ORDER BY t.name, t.id`,
			viewer.SteamID, viewer.Admin,
		)
		teams := []Team{}
		if err == nil {
			teams, err = pgx.AppendRows(teams, rows, pgx.RowToStructByPos[Team])
		}
		if err != nil {
			fail(w, "failed to load teams", err)
			return
		}
		writeJSON(w, teams)
	}
}

// NewCreateHandler creates a team, or an opponent followed by an existing one.
// The person who creates a team becomes its captain. Without openCreation,
// only administrators create teams: each one can store demos, which are large.
func NewCreateHandler(pool *pgxpool.Pool, openCreation bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		var input teamInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		input.Name = strings.TrimSpace(input.Name)
		if input.Name == "" {
			http.Error(w, "name is required", http.StatusBadRequest)
			return
		}
		steamids, err := parseSteamIDs(input.Members)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		var ownerID *int64
		if input.OwnerTeamID != nil {
			id, err := strconv.ParseInt(*input.OwnerTeamID, 10, 64)
			if err != nil {
				http.Error(w, "invalid owner team id", http.StatusBadRequest)
				return
			}
			role, err := access.TeamRole(r.Context(), pool, viewer, id)
			if err != nil && !errors.Is(err, access.ErrNoAccess) {
				fail(w, "failed to create team", err)
				return
			}
			if !role.CanManage() {
				http.Error(w, "only captains and coaches can add an opponent", http.StatusForbidden)
				return
			}
			ownerID = &id
		} else if !viewer.Admin && !openCreation {
			http.Error(w, "only an administrator can create a team", http.StatusForbidden)
			return
		}

		team := Team{Name: input.Name, Members: input.Members, OwnerTeamID: input.OwnerTeamID, Role: access.Captain}
		err = pgx.BeginFunc(r.Context(), pool, func(tx pgx.Tx) error {
			var id int64
			// An opponent of an opponent makes no sense.
			err := tx.QueryRow(
				r.Context(),
				"INSERT INTO teams (name, owner_team_id) SELECT $1, (SELECT coalesce(owner_team_id, id) FROM teams WHERE id = $2) RETURNING id",
				input.Name, ownerID,
			).Scan(&id)
			if err != nil {
				return err
			}
			team.ID = strconv.FormatInt(id, 10)
			if err := replaceRoster(r.Context(), tx, id, steamids); err != nil {
				return err
			}
			if ownerID == nil && !viewer.Admin {
				return setRole(r.Context(), tx, id, viewer.SteamID, access.Captain)
			}
			return nil
		})
		if isUniqueViolation(err) {
			http.Error(w, "a team already has this name", http.StatusConflict)
			return
		}
		if err != nil {
			fail(w, "failed to create team", err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		writeJSON(w, team)
	}
}

// NewUpdateHandler renames a team and replaces its roster. Members who stay
// keep their role.
func NewUpdateHandler(pool *pgxpool.Pool) http.HandlerFunc {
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
		input.Name = strings.TrimSpace(input.Name)
		if input.Name == "" {
			http.Error(w, "name is required", http.StatusBadRequest)
			return
		}
		steamids, err := parseSteamIDs(input.Members)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		err = pgx.BeginFunc(r.Context(), pool, func(tx pgx.Tx) error {
			if _, err := tx.Exec(r.Context(), "UPDATE teams SET name = $1 WHERE id = $2", input.Name, id); err != nil {
				return err
			}
			return replaceRoster(r.Context(), tx, id, steamids)
		})
		if isUniqueViolation(err) {
			http.Error(w, "a team already has this name", http.StatusConflict)
			return
		}
		if err != nil {
			fail(w, "failed to update team", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func NewDeleteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, err := pool.Exec(r.Context(), "DELETE FROM teams WHERE id = $1::bigint", r.PathValue("id")); err != nil {
			fail(w, "failed to delete team", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func parseSteamIDs(raw []string) ([]int64, error) {
	steamids := make([]int64, 0, len(raw))
	for _, s := range raw {
		id, err := strconv.ParseInt(s, 10, 64)
		if err != nil || id <= 0 {
			return nil, errors.New("members must be numeric steamids")
		}
		steamids = append(steamids, id)
	}
	return steamids, nil
}

// replaceRoster sets who plays in a team. Someone who can open the team
// without being in the roster, such as a coach, stays.
func replaceRoster(ctx context.Context, tx pgx.Tx, teamID int64, steamids []int64) error {
	if _, err := tx.Exec(
		ctx,
		"DELETE FROM team_members WHERE team_id = $1 AND role IS NULL AND steamid <> ALL($2)",
		teamID, steamids,
	); err != nil {
		return err
	}
	_, err := tx.Exec(
		ctx,
		`INSERT INTO team_members (team_id, steamid)
		SELECT $1, steamid FROM unnest($2::bigint[]) WITH ORDINALITY AS roster (steamid, position) ORDER BY position
		ON CONFLICT (team_id, steamid) DO NOTHING`,
		teamID, steamids,
	)
	return err
}

type execer interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

func setRole(ctx context.Context, db execer, teamID, steamID int64, role access.Role) error {
	_, err := db.Exec(
		ctx,
		`INSERT INTO team_members (team_id, steamid, role) VALUES ($1, $2, $3)
		ON CONFLICT (team_id, steamid) DO UPDATE SET role = EXCLUDED.role`,
		teamID, steamID, role,
	)
	return err
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == uniqueViolation
}

func fail(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}

// NewExampleHandler shows a team to anyone signed in, or stops showing it. It
// must only be reachable by administrators.
func NewExampleHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}
		var input struct {
			Example bool `json:"example"`
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		tag, err := pool.Exec(r.Context(), "UPDATE teams SET example = $2 WHERE id = $1 AND owner_team_id IS NULL", id, input.Example)
		switch {
		case err != nil:
			fail(w, "failed to change the example team", err)
		case tag.RowsAffected() == 0:
			http.Error(w, "team not found", http.StatusNotFound)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}
