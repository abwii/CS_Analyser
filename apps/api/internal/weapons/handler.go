package weapons

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	defaultMatches = 10
	maxMatches     = 30
)

// NewHandler returns what a player wins and loses with each weapon over their
// latest matches.
func NewHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		steamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid player id", http.StatusBadRequest)
			return
		}
		filter, err := demofilter.Parse(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		latest := defaultMatches
		if filter.Latest > 0 {
			latest = min(filter.Latest, maxMatches)
		}
		data, err := matchdata.LoadPlayer(r.Context(), pool, matchdata.PlayerFilter{
			SteamID: steamID, Matches: 2 * latest, Types: filter.Types, Viewer: access.PlayerDemoFilter(r.Context()), NoTracks: true,
		})
		if err != nil {
			log.Printf("failed to load the weapons of a player: %v", err)
			http.Error(w, "failed to load the weapons", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(build(data, steamID, latest)); err != nil {
			log.Printf("failed to write the weapons of a player: %v", err)
		}
	}
}
