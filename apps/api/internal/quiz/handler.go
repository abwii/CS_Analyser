package quiz

import (
	"context"
	"encoding/json"
	"log"
	"math/rand/v2"
	"net/http"
	"slices"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

// Series is what GET /teams/{id}/quiz answers.
type Series struct {
	StopSeconds float64 `json:"stopSeconds"`
	// Available is how many rounds the series is drawn from.
	Available int        `json:"available"`
	Questions []Question `json:"questions"`
}

// NewHandler draws a series among the attacks of a team on a map, or those it
// defended against.
func NewHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, query := r.Context(), r.URL.Query()
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || query.Get("map") == "" {
			http.Error(w, "a team id and a map are required", http.StatusBadRequest)
			return
		}
		side := query.Get("side")
		if side == "" {
			side = matchdata.T
		}
		if side != matchdata.T && side != matchdata.CT {
			http.Error(w, "side must be t or ct", http.StatusBadRequest)
			return
		}
		filter, err := demofilter.Parse(query)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		data, err := matchdata.Load(ctx, pool, matchdata.Filter{
			TeamID: teamID, MapName: query.Get("map"), Filter: filter, Viewer: access.FromContext(ctx).DemoFilter(),
		})
		questions := []Question{}
		if err == nil {
			questions, err = withReplay(ctx, pool, ask(data, side))
		}
		if err != nil {
			log.Printf("failed to draw a quiz: %v", err)
			http.Error(w, "failed to draw a series", http.StatusInternalServerError)
			return
		}
		series := Series{StopSeconds: StopSeconds, Available: len(questions)}
		rand.Shuffle(len(questions), func(i, j int) { questions[i], questions[j] = questions[j], questions[i] })
		series.Questions = questions[:min(len(questions), SeriesLength)]
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(series); err != nil {
			log.Printf("failed to write a quiz: %v", err)
		}
	}
}

// withReplay leaves out the rounds that cannot be watched.
func withReplay(ctx context.Context, pool *pgxpool.Pool, questions []Question) ([]Question, error) {
	type key struct {
		demoID string
		round  int
	}
	demoIDs := []string{}
	for _, question := range questions {
		if !slices.Contains(demoIDs, question.DemoID) {
			demoIDs = append(demoIDs, question.DemoID)
		}
	}
	rows, err := pool.Query(
		ctx,
		`SELECT r.demo_id::text, r.round FROM demo_rounds r JOIN demos d ON d.id = r.demo_id
		WHERE r.demo_id = ANY($1::text[]::bigint[]) AND d.replay_key IS NOT NULL AND r.replay_offset IS NOT NULL`,
		demoIDs,
	)
	if err != nil {
		return nil, err
	}
	watchable := map[key]bool{}
	var found key
	if _, err := pgx.ForEachRow(rows, []any{&found.demoID, &found.round}, func() error {
		watchable[found] = true
		return nil
	}); err != nil {
		return nil, err
	}
	return slices.DeleteFunc(questions, func(question Question) bool {
		return !watchable[key{question.DemoID, question.Round.Round}]
	}), nil
}
