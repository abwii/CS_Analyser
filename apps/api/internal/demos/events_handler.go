package demos

import (
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/redis/go-redis/v9"
)

const eventsChannel = "demo-processed"
const heartbeatInterval = 30 * time.Second

// NewEventsHandler streams a Server-Sent Events notification every time the
// Rust worker finishes processing a demo (published on the Redis
// "demo-processed" channel), so the frontend can refresh its list in real
// time instead of polling /demos on a fixed interval.
func NewEventsHandler(redisClient *redis.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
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
