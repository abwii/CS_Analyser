package demos

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

type demoDetailsInput struct {
	PlayedAt  time.Time `json:"playedAt"`
	MatchType string    `json:"matchType"`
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

		tag, err := pool.Exec(
			r.Context(),
			"UPDATE demos SET played_at = $2, match_type = $3 WHERE id = $1",
			demoID, input.PlayedAt, input.MatchType,
		)
		if err != nil {
			log.Printf("failed to update demo: %v", err)
			http.Error(w, "failed to update demo", http.StatusInternalServerError)
			return
		}
		if tag.RowsAffected() == 0 {
			http.Error(w, "demo not found", http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
