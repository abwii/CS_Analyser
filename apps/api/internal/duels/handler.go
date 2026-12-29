package duels

import (
	"cmp"
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"slices"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/radar"
)

// groundCell is the size, in game units, of the squares that draw a map
// without a radar image.
const groundCell = 64

// Report is what GET /teams/{id}/duels answers.
type Report struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Map       radar.Map         `json:"map"`
	Ground    [][3]int          `json:"ground"`
	MinSample int               `json:"minSample"`
	Matches   int               `json:"matches"`
	Rounds    []dossier.Round   `json:"rounds"`
	Names     map[string]string `json:"names"`
	Duels     []Duel            `json:"duels"`
	Posts     []Post            `json:"posts"`
}

// NewHandler returns the duels of a team on a map.
func NewHandler(pool *pgxpool.Pool, publicBaseURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, mapName := r.Context(), r.URL.Query().Get("map")
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || mapName == "" {
			http.Error(w, "a team id and a map are required", http.StatusBadRequest)
			return
		}
		filter, err := demofilter.Parse(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		report := Report{ID: strconv.FormatInt(teamID, 10), MinSample: dossier.MinSample, Ground: [][3]int{}, Names: map[string]string{}}
		err = pool.QueryRow(ctx, "SELECT name FROM teams WHERE id = $1", teamID).Scan(&report.Name)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}
		if err == nil {
			report.Map, err = radar.Load(ctx, pool, mapName, publicBaseURL)
		}
		var data matchdata.Dataset
		if err == nil {
			data, err = matchdata.Load(ctx, pool, matchdata.Filter{
				TeamID: teamID, MapName: mapName, Filter: filter, Viewer: access.FromContext(ctx).DemoFilter(),
			})
		}
		if err != nil {
			log.Printf("failed to load the duels of a team: %v", err)
			http.Error(w, "failed to load the duels", http.StatusInternalServerError)
			return
		}

		report.Matches, report.Rounds = data.Demos(), dossier.References(data)
		report.Duels, report.Posts = List(data), Posts(data)
		for id, name := range data.Names {
			report.Names[strconv.FormatInt(id, 10)] = name
		}
		if report.Map.ImageURL == "" || report.Map.Bounds == nil {
			report.Ground = ground(data)
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(report); err != nil {
			log.Printf("failed to write the duels of a team: %v", err)
		}
	}
}

func ground(data matchdata.Dataset) [][3]int {
	cell := func(value float64) int { return int(math.Round(value/groundCell)) * groundCell }
	seen := map[[3]int]bool{}
	cells := [][3]int{}
	for _, round := range data.Rounds {
		for _, track := range round.Tracks {
			for _, sample := range track {
				at := [3]int{cell(sample.X), cell(sample.Y), cell(sample.Z)}
				if !seen[at] {
					seen[at] = true
					cells = append(cells, at)
				}
			}
		}
	}
	slices.SortFunc(cells, func(a, b [3]int) int {
		return cmp.Or(cmp.Compare(a[0], b[0]), cmp.Compare(a[1], b[1]), cmp.Compare(a[2], b[2]))
	})
	return cells
}
