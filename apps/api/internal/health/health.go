// Package health reports whether the API can actually reach its
// dependencies, not just whether the process is running - the difference
// between a liveness check and a readiness check.
package health

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

const pingTimeout = 2 * time.Second

type status struct {
	Status   string `json:"status"`
	Database string `json:"database"`
	Redis    string `json:"redis"`
}

// NewHandler pings Postgres and Redis on every call, with a short timeout,
// and reports 503 if either is unreachable. It's deliberately unauthenticated
// and lightweight enough to be called every few seconds by a load balancer
// or orchestrator.
func NewHandler(pool *pgxpool.Pool, redisClient *redis.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), pingTimeout)
		defer cancel()

		result := status{Status: "ok", Database: "ok", Redis: "ok"}
		healthy := true

		if err := pool.Ping(ctx); err != nil {
			log.Printf("health check: database unreachable: %v", err)
			result.Database = "unreachable"
			healthy = false
		}
		if err := redisClient.Ping(ctx).Err(); err != nil {
			log.Printf("health check: redis unreachable: %v", err)
			result.Redis = "unreachable"
			healthy = false
		}

		w.Header().Set("Content-Type", "application/json")
		if !healthy {
			result.Status = "unavailable"
			w.WriteHeader(http.StatusServiceUnavailable)
		}
		if err := json.NewEncoder(w).Encode(result); err != nil {
			log.Printf("failed to write health check response: %v", err)
		}
	}
}
