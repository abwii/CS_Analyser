package demos

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const (
	teamNumberT  = 2
	teamNumberCT = 3
)

var (
	errDemoNotFound = errors.New("demo not found")
	errTeamNotFound = errors.New("team not found")
)

// demoTeamsInput tags each side of a demo with a team id. A null or missing
// side clears its manual tag, falling back to roster detection.
type demoTeamsInput struct {
	T  *string `json:"t"`
	CT *string `json:"ct"`
}

func (input demoTeamsInput) parse() (map[int]int64, error) {
	tags := map[int]int64{}
	for number, raw := range map[int]*string{teamNumberT: input.T, teamNumberCT: input.CT} {
		if raw == nil {
			continue
		}
		id, err := strconv.ParseInt(*raw, 10, 64)
		if err != nil {
			return nil, errors.New("team ids must be numeric")
		}
		tags[number] = id
	}
	if len(tags) == 2 && tags[teamNumberT] == tags[teamNumberCT] {
		return nil, errors.New("a team cannot play both sides of the same demo")
	}
	return tags, nil
}

// NewUpdateTeamsHandler replaces the manual team tags of a demo, among the
// teams of the viewer.
func NewUpdateTeamsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		var input demoTeamsInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		tags, err := input.parse()
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		if err := replaceTeamTags(r.Context(), pool, access.FromContext(r.Context()), demoID, tags); err != nil {
			switch {
			case errors.Is(err, errDemoNotFound):
				http.Error(w, "demo not found", http.StatusNotFound)
			case errors.Is(err, errTeamNotFound):
				http.Error(w, "team not found", http.StatusNotFound)
			default:
				log.Printf("failed to update demo teams: %v", err)
				http.Error(w, "failed to update demo teams", http.StatusInternalServerError)
			}
			return
		}

		w.WriteHeader(http.StatusNoContent)
	}
}

func replaceTeamTags(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, demoID int64, tags map[int]int64) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Locking the demo row serializes concurrent edits of its tags.
		var id int64
		if err := tx.QueryRow(ctx, "SELECT id FROM demos WHERE id = $1 FOR UPDATE", demoID).Scan(&id); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return errDemoNotFound
			}
			return err
		}
		for _, teamID := range tags {
			role, err := access.TeamRole(ctx, pool, viewer, teamID)
			if errors.Is(err, access.ErrNoAccess) || (err == nil && !role.CanManage()) {
				return errTeamNotFound
			}
			if err != nil {
				return err
			}
		}
		if _, err := tx.Exec(
			ctx,
			`DELETE FROM demo_teams dt USING teams t
			WHERE dt.demo_id = $1 AND t.id = dt.team_id AND ($2 OR EXISTS (
				SELECT 1 FROM team_members own
				WHERE own.team_id = coalesce(t.owner_team_id, t.id) AND own.steamid = $3 AND own.role IN ('captain', 'coach')
			))`,
			demoID, viewer.Admin, viewer.SteamID,
		); err != nil {
			return err
		}
		for number, teamID := range tags {
			if _, err := tx.Exec(
				ctx,
				"INSERT INTO demo_teams (demo_id, team_id, team_number) VALUES ($1, $2, $3)",
				demoID, teamID, number,
			); err != nil {
				return err
			}
		}
		return nil
	})
}
