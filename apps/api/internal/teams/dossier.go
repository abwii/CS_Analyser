package teams

import (
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

// NewDossierHandler sums up how a team plays one map.
func NewDossierHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}
		mapName := r.URL.Query().Get("map")
		if mapName == "" {
			http.Error(w, "map is required", http.StatusBadRequest)
			return
		}
		types, err := matchtype.ParseFilter(r.URL.Query().Get("types"))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		name, err := loadTeamName(r.Context(), pool, teamID)
		if errors.Is(err, errTeamNotFound) {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}
		var data matchdata.Dataset
		if err == nil {
			data, err = matchdata.Load(r.Context(), pool, matchdata.Filter{
				TeamID: teamID, MapName: mapName, Types: types, Viewer: access.FromContext(r.Context()).DemoFilter(),
			})
		}
		if err != nil {
			log.Printf("failed to load team dossier: %v", err)
			http.Error(w, "failed to load team dossier", http.StatusInternalServerError)
			return
		}

		result := dossier.Build(data)
		result.ID, result.Name, result.MapName = strconv.FormatInt(teamID, 10), name, mapName
		writeJSON(w, result)
	}
}
