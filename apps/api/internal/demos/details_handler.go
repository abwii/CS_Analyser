package demos

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

type demoDetailsInput struct {
	PlayedAt  time.Time `json:"playedAt"`
	MatchType string    `json:"matchType"`
	// SharedWith replaces the teams that can see the demo. Administrators only,
	// left alone when missing.
	SharedWith *[]string `json:"sharedWith"`
	// SeasonIDs replaces the seasons of the demo, for the teams the viewer
	// manages. Left alone when missing.
	SeasonIDs *[]string `json:"seasonIds"`
}

// NewUpdateDetailsHandler corrects what the demo file does not say.
func NewUpdateDetailsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		var input demoDetailsInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil || input.PlayedAt.IsZero() {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if !matchtype.Valid(input.MatchType) {
			http.Error(w, matchtype.ErrInvalid.Error(), http.StatusBadRequest)
			return
		}

		if input.SharedWith != nil && !access.FromContext(r.Context()).Admin {
			http.Error(w, "only an administrator can share a demo with other teams", http.StatusForbidden)
			return
		}

		err = pgx.BeginFunc(r.Context(), pool, func(tx pgx.Tx) error {
			tag, err := tx.Exec(
				r.Context(),
				"UPDATE demos SET played_at = $2, match_type = $3 WHERE id = $1",
				demoID, input.PlayedAt, input.MatchType,
			)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return errDemoNotFound
			}
			if input.SeasonIDs != nil {
				if err := fileInSeasons(r.Context(), tx, access.FromContext(r.Context()), demoID, *input.SeasonIDs); err != nil {
					return err
				}
			}
			if input.SharedWith == nil {
				return nil
			}
			if _, err := tx.Exec(r.Context(), "DELETE FROM demo_access WHERE demo_id = $1", demoID); err != nil {
				return err
			}
			// Demos go to teams, not to the opponents they follow.
			_, err = tx.Exec(
				r.Context(),
				`INSERT INTO demo_access (demo_id, team_id)
				SELECT $1, id FROM teams WHERE id::text = ANY($2) AND owner_team_id IS NULL`,
				demoID, *input.SharedWith,
			)
			return err
		})
		if errors.Is(err, errDemoNotFound) {
			http.Error(w, "demo not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("failed to update demo: %v", err)
			http.Error(w, "failed to update demo", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func fileInSeasons(ctx context.Context, tx pgx.Tx, viewer access.Viewer, demoID int64, seasonIDs []string) error {
	const managed = `SELECT s.id FROM seasons s
		WHERE $2 OR EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = s.team_id AND m.steamid = $3 AND m.role IN ('captain', 'coach'))`
	if _, err := tx.Exec(
		ctx, "DELETE FROM demo_seasons WHERE demo_id = $1 AND season_id IN ("+managed+") AND season_id::text <> ALL($4)",
		demoID, viewer.Admin, viewer.SteamID, seasonIDs,
	); err != nil {
		return err
	}
	_, err := tx.Exec(
		ctx, "INSERT INTO demo_seasons (demo_id, season_id) SELECT $1::bigint, id FROM ("+managed+") own WHERE id::text = ANY($4) ON CONFLICT DO NOTHING",
		demoID, viewer.Admin, viewer.SteamID, seasonIDs,
	)
	return err
}
