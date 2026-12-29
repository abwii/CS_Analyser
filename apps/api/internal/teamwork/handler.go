package teamwork

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/strats"
)

// latestMatches keeps the report on how the team plays now.
const latestMatches = 20

// NewHandler reports how a team plays together over its latest matches.
func NewHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}
		filter, err := demofilter.Parse(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		// A whole season is worth reading at once.
		if filter.Latest == 0 && filter.SeasonID == nil {
			filter.Latest = latestMatches
		}

		ctx := r.Context()
		var name string
		err = pool.QueryRow(ctx, "SELECT name FROM teams WHERE id = $1", teamID).Scan(&name)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}
		var data matchdata.Dataset
		if err == nil {
			data, err = matchdata.Load(ctx, pool, matchdata.Filter{
				TeamID: teamID, Filter: filter, Viewer: access.FromContext(ctx).DemoFilter(),
			})
		}
		var played []string
		if err == nil {
			played, err = strats.Played(ctx, pool, teamID, data.Rounds)
		}
		names := map[string]string{}
		if err == nil {
			var rows pgx.Rows
			if rows, err = pool.Query(ctx, "SELECT id::text, name FROM strats WHERE team_id = $1", teamID); err == nil {
				var id, stratName string
				_, err = pgx.ForEachRow(rows, []any{&id, &stratName}, func() error {
					names[id] = stratName
					return nil
				})
			}
		}
		if err != nil {
			log.Printf("failed to measure the team: %v", err)
			http.Error(w, "failed to measure the team", http.StatusInternalServerError)
			return
		}

		report := Build(data, played)
		report.ID, report.Name = strconv.FormatInt(teamID, 10), name
		for i := range report.Strats {
			report.Strats[i].Name = names[report.Strats[i].StratID]
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(report); err != nil {
			log.Printf("failed to write team report: %v", err)
		}
	}
}
