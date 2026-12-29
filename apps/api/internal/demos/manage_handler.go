package demos

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

// EnqueueFunc asks the worker to parse a demo file already in storage.
type EnqueueFunc func(ctx context.Context, bucket, key string) error

type ObjectDeleter interface {
	DeleteObject(ctx context.Context, input *s3.DeleteObjectInput, opts ...func(*s3.Options)) (*s3.DeleteObjectOutput, error)
}

// NewReprocessHandler parses a stored demo again, for example after a change
// in the stats computation. The worker replaces the existing rows.
func NewReprocessHandler(pool *pgxpool.Pool, enqueue EnqueueFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		bucket, keys, ok := findDemoFiles(
			w, r, pool, "SELECT s3_bucket, CASE WHEN file_deleted_at IS NULL THEN ARRAY[s3_key] ELSE '{}' END FROM demos WHERE id = $1",
		)
		if !ok {
			return
		}
		if len(keys) == 0 {
			http.Error(w, "the original file was removed: send the demo again to process it", http.StatusConflict)
			return
		}
		key := keys[0]
		// Demos stored before uploads were tracked get their row here.
		if _, err := pool.Exec(
			r.Context(),
			`INSERT INTO demo_uploads (s3_bucket, s3_key, file_name, played_at, match_type, demo_id)
			SELECT s3_bucket, s3_key, 'Demo ' || id, played_at, match_type, id FROM demos WHERE s3_bucket = $1 AND s3_key = $2
			ON CONFLICT (s3_bucket, s3_key) DO UPDATE SET status = 'queued', error = NULL, created_at = now()`,
			bucket, key,
		); err != nil {
			log.Printf("failed to record upload: %v", err)
			http.Error(w, "failed to enqueue demo", http.StatusInternalServerError)
			return
		}
		if err := enqueue(r.Context(), bucket, key); err != nil {
			log.Printf("failed to enqueue demo: %v", err)
			http.Error(w, "failed to enqueue demo", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusAccepted)
	}
}

// NewDeleteHandler removes a demo with its stats, then its files. A file that
// cannot be deleted is only logged: nothing refers to it anymore. A demo that
// other teams also use is only taken away from the teams of the viewer.
func NewDeleteHandler(pool *pgxpool.Pool, storage ObjectDeleter) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if viewer := access.FromContext(r.Context()); !viewer.Admin {
			var shared bool
			err := pool.QueryRow(
				r.Context(),
				`WITH removed AS (
					DELETE FROM demo_access da USING team_members tm
					WHERE da.demo_id::text = $1 AND tm.team_id = da.team_id AND tm.steamid = $2 AND tm.role IN ('captain', 'coach')
					RETURNING da.team_id
				)
				SELECT EXISTS (
					SELECT 1 FROM demo_access WHERE demo_id::text = $1 AND team_id NOT IN (SELECT team_id FROM removed)
				)`,
				r.PathValue("id"), viewer.SteamID,
			).Scan(&shared)
			if err != nil {
				log.Printf("failed to remove demo access: %v", err)
				http.Error(w, "failed to delete demo", http.StatusInternalServerError)
				return
			}
			if shared {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		bucket, keys, ok := findDemoFiles(
			w, r, pool, "DELETE FROM demos WHERE id = $1 RETURNING s3_bucket, array_remove(ARRAY[s3_key, replay_key], NULL)",
		)
		if !ok {
			return
		}
		for _, key := range keys {
			if _, err := storage.DeleteObject(r.Context(), &s3.DeleteObjectInput{
				Bucket: aws.String(bucket),
				Key:    aws.String(key),
			}); err != nil {
				log.Printf("failed to delete demo file %s/%s: %v", bucket, key, err)
			}
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// findDemoFiles runs a query returning the bucket and keys of the demo named in
// the path. It writes the error response itself when it returns false.
func findDemoFiles(w http.ResponseWriter, r *http.Request, pool *pgxpool.Pool, query string) (bucket string, keys []string, ok bool) {
	demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		http.Error(w, "invalid demo id", http.StatusBadRequest)
		return "", nil, false
	}
	err = pool.QueryRow(r.Context(), query, demoID).Scan(&bucket, &keys)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "demo not found", http.StatusNotFound)
		return "", nil, false
	}
	if err != nil {
		log.Printf("failed to load demo: %v", err)
		http.Error(w, "failed to load demo", http.StatusInternalServerError)
		return "", nil, false
	}
	return bucket, keys, true
}
