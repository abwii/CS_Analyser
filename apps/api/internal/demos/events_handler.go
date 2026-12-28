package demos

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const eventsChannel = "demo-processed"
const heartbeatInterval = 30 * time.Second

// NewEventsHandler streams a Server-Sent Events notification every time the
// Rust worker finishes processing a demo (published on the Redis
// "demo-processed" channel), so the frontend can refresh its list in real
// time instead of polling /demos on a fixed interval. Viewers only hear about
// the files sent for their own teams.
func NewEventsHandler(pool *pgxpool.Pool, redisClient *redis.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}

		ctx := r.Context()
		sub := redisClient.Subscribe(ctx, eventsChannel)
		defer sub.Close()

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.WriteHeader(http.StatusOK)
		flusher.Flush()

		messages := sub.Channel()
		heartbeat := time.NewTicker(heartbeatInterval)
		defer heartbeat.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case msg, open := <-messages:
				if !open {
					return
				}
				if !concerns(ctx, pool, viewer, msg.Payload) {
					continue
				}
				if _, err := fmt.Fprintf(w, "event: demo-processed\ndata: %s\n\n", msg.Payload); err != nil {
					log.Printf("failed to write demo event: %v", err)
					return
				}
				flusher.Flush()
			case <-heartbeat.C:
				if _, err := fmt.Fprint(w, ": heartbeat\n\n"); err != nil {
					return
				}
				flusher.Flush()
			}
		}
	}
}

func concerns(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, payload string) bool {
	if viewer.Admin {
		return true
	}
	var file struct{ Bucket, Key string }
	if err := json.Unmarshal([]byte(payload), &file); err != nil {
		return false
	}
	var member bool
	if err := pool.QueryRow(
		ctx,
		`SELECT EXISTS (
			SELECT 1
			FROM demo_uploads u
			JOIN team_members tm ON tm.team_id = u.team_id
			WHERE u.s3_bucket = $1 AND u.s3_key = $2 AND tm.steamid = $3 AND tm.role IS NOT NULL
		)`,
		file.Bucket, file.Key, viewer.SteamID,
	).Scan(&member); err != nil {
		log.Printf("failed to check demo event: %v", err)
		return false
	}
	return member
}
