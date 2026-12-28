package demos

import (
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const recentUploads = 20

type Upload struct {
	ID       string `json:"id"`
	FileName string `json:"fileName"`
	Status   string `json:"status"`
	// Error is the reason of a failure. A queued upload with one failed for a
	// passing reason and will be tried again.
	Error *string `json:"error"`
	// DemoID is the demo made from the file, or the existing one when the file
	// is a duplicate.
	DemoID    *string   `json:"demoId"`
	CreatedAt time.Time `json:"createdAt"`
}

// NewUploadsHandler lists the last files sent for the teams the viewer manages,
// with their progress.
func NewUploadsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		rows, err := pool.Query(
			r.Context(),
			`SELECT id::text, file_name, status, error, demo_id::text, created_at
			FROM demo_uploads u
			WHERE $2 OR EXISTS (
				SELECT 1 FROM team_members own
				WHERE own.team_id = u.team_id AND own.steamid = $3 AND own.role IN ('captain', 'coach')
			)
			ORDER BY created_at DESC, id DESC
			LIMIT $1`,
			recentUploads, viewer.Admin, viewer.SteamID,
		)
		uploads := []Upload{}
		if err == nil {
			uploads, err = pgx.AppendRows(uploads, rows, pgx.RowToStructByPos[Upload])
		}
		if err != nil {
			log.Printf("failed to load uploads: %v", err)
			http.Error(w, "failed to load uploads", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(uploads); err != nil {
			log.Printf("failed to write uploads response: %v", err)
		}
	}
}
