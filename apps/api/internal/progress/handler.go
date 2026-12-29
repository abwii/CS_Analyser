package progress

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"slices"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/habits"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/teamwork"
)

// latestMatches is how far back a curve goes. Comparing two periods tries every
// way to share them, so it must stay low.
const latestMatches = 20

type Progress struct {
	Statistics []Statistic `json:"statistics"`
	Goals      []Goal      `json:"goals"`
}

// NewHandler follows a team, or one of its players when one is given.
func NewHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, teamID := r.Context(), pathID(r, "id")
		filter, err := demofilter.Parse(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		var (
			steamID    *int64
			statistics []Statistic
		)
		if raw := r.URL.Query().Get("player"); raw != "" {
			parsed, parseErr := strconv.ParseInt(raw, 10, 64)
			if parseErr != nil {
				http.Error(w, "invalid player id", http.StatusBadRequest)
				return
			}
			var member bool
			if err := pool.QueryRow(
				ctx, "SELECT EXISTS (SELECT 1 FROM team_members WHERE team_id = $1 AND steamid = $2)", teamID, parsed,
			).Scan(&member); err != nil {
				fail(w, "failed to load the roster", err)
				return
			}
			if !member {
				http.Error(w, "this player is not in the team", http.StatusNotFound)
				return
			}
			steamID = &parsed
			statistics, err = followPlayer(ctx, pool, parsed, filter.SeasonID)
		} else {
			statistics, err = followTeam(ctx, pool, teamID, filter)
		}
		progress := Progress{Statistics: statistics}
		if err == nil {
			progress.Goals, err = loadGoals(ctx, pool, teamID, steamID, statistics)
		}
		if err != nil {
			fail(w, "failed to load the progress", err)
			return
		}
		writeJSON(w, http.StatusOK, progress)
	}
}

func teamStatistics() []Statistic {
	statistics := []Statistic{}
	for _, id := range teamwork.IDs() {
		statistics = append(statistics, Statistic{ID: string(id), Unit: "%", HigherIsBetter: true, MinSample: dossier.MinSample, Points: []Point{}})
	}
	return statistics
}

func playerStatistics() []Statistic {
	statistics := []Statistic{}
	for _, rule := range habits.Rules() {
		statistics = append(statistics, Statistic{
			ID: string(rule.ID), Unit: rule.Unit, HigherIsBetter: rule.HigherIsBetter, MinSample: rule.MinSample, Points: []Point{},
		})
	}
	return statistics
}

func followTeam(ctx context.Context, pool *pgxpool.Pool, teamID int64, filter demofilter.Filter) ([]Statistic, error) {
	if filter.Latest == 0 || filter.Latest > latestMatches {
		filter.Latest = latestMatches
	}
	data, err := matchdata.Load(ctx, pool, matchdata.Filter{
		TeamID: teamID, Filter: filter, Viewer: access.FromContext(ctx).DemoFilter(),
	})
	if err != nil {
		return nil, err
	}
	statistics := teamStatistics()
	for from := 0; from < len(data.Rounds); {
		to := from
		for to < len(data.Rounds) && data.Rounds[to].DemoID == data.Rounds[from].DemoID {
			to++
		}
		first := data.Rounds[from]
		measures := teamwork.Measures(data.Rounds[from:to])
		for i := range statistics {
			if measure, ok := measures[teamwork.ID(statistics[i].ID)]; ok {
				statistics[i].Points = append(statistics[i].Points, Point{
					DemoID: strconv.FormatInt(first.DemoID, 10), MapName: first.MapName, PlayedAt: first.PlayedAt, MatchType: first.MatchType,
					Value: 100 * float64(measure.Count) / float64(measure.Of), Of: measure.Of,
				})
			}
		}
		from = to
	}
	for i := range statistics {
		statistics[i].follow()
	}
	return statistics, nil
}

func followPlayer(ctx context.Context, pool *pgxpool.Pool, steamID int64, seasonID *int64) ([]Statistic, error) {
	found, err := habits.Load(ctx, pool, steamID, access.FromContext(ctx).DemoFilter(), seasonID)
	if err != nil {
		return nil, err
	}
	statistics := playerStatistics()
	for _, match := range slices.Backward(found.Matches) {
		for _, value := range match.Values {
			for i := range statistics {
				if statistics[i].ID == string(value.Rule) {
					statistics[i].Points = append(statistics[i].Points, Point{
						DemoID: match.DemoID, MapName: match.MapName, PlayedAt: match.PlayedAt, MatchType: match.MatchType, Value: value.Value, Of: value.Of,
					})
				}
			}
		}
	}
	for i := range statistics {
		statistics[i].follow()
	}
	return statistics, nil
}

// pathID reads an id of the path. An invalid one is 0, which matches nothing.
func pathID(r *http.Request, name string) int64 {
	value, _ := strconv.ParseInt(r.PathValue(name), 10, 64)
	return value
}

func fail(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		log.Printf("failed to write progress response: %v", err)
	}
}
