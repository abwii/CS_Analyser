// Package retention removes the original files of the demos after a while, and
// tells how much room is taken. Stats and replays are stored apart: they stay.
package retention

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	checkEvery = time.Hour
	atOnce     = 100
)

type Storage interface {
	DeleteObject(ctx context.Context, params *s3.DeleteObjectInput, optFns ...func(*s3.Options)) (*s3.DeleteObjectOutput, error)
	s3.ListObjectsV2APIClient
}

// Files looks after the original files. They are kept forever when Days is 0.
type Files struct {
	Pool    *pgxpool.Pool
	Storage Storage
	Bucket  string
	Days    int
}

// Run removes the old files until the context ends.
func (f Files) Run(ctx context.Context) {
	if f.Days == 0 {
		return
	}
	for {
		removed, err := f.removeBefore(ctx, time.Now().AddDate(0, 0, -f.Days))
		if removed > 0 {
			log.Printf("removed the original files of %d demos older than %d days", removed, f.Days)
		}
		if err != nil && ctx.Err() == nil {
			log.Printf("failed to remove old demo files: %v", err)
		}
		// There may be more of them.
		if removed == atOnce && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(checkEvery):
		}
	}
}

type file struct {
	demoID      int64
	bucket, key string
}

// removeBefore leaves alone the files that are waiting for the worker.
func (f Files) removeBefore(ctx context.Context, before time.Time) (removed int, err error) {
	rows, err := f.Pool.Query(
		ctx,
		`SELECT d.id, d.s3_bucket, d.s3_key FROM demos d
		WHERE d.file_deleted_at IS NULL AND d.file_added_at < $1 AND NOT EXISTS (
			SELECT 1 FROM demo_uploads u
			WHERE u.s3_bucket = d.s3_bucket AND u.s3_key = d.s3_key AND u.status IN ('queued', 'processing')
		)
		ORDER BY d.file_added_at LIMIT $2`,
		before, atOnce,
	)
	if err != nil {
		return 0, err
	}
	old, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (file, error) {
		var found file
		err := row.Scan(&found.demoID, &found.bucket, &found.key)
		return found, err
	})
	if err != nil {
		return 0, err
	}
	var failures []error
	for _, found := range old {
		// The file goes first: what is written after a crash is still true.
		if _, err := f.Storage.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(found.bucket), Key: aws.String(found.key)}); err != nil {
			failures = append(failures, err)
			continue
		}
		if _, err := f.Pool.Exec(ctx, "UPDATE demos SET file_deleted_at = now() WHERE id = $1 AND s3_key = $2", found.demoID, found.key); err != nil {
			failures = append(failures, err)
			continue
		}
		removed++
	}
	return removed, errors.Join(failures...)
}

// Room is what a kind of file takes.
type Room struct {
	Files int   `json:"files"`
	Bytes int64 `json:"bytes"`
}

// Usage is what the storage holds.
type Usage struct {
	Demos   Room `json:"demos"`
	Replays Room `json:"replays"`
	// Images are the radars and photos of the maps.
	Images Room `json:"images"`
	// Removed counts the demos whose original file is gone.
	Removed int `json:"removed"`
	// Days is how long original files are kept, 0 for ever.
	Days int `json:"days"`
}

// Usage adds up the files of the storage.
func (f Files) Usage(w http.ResponseWriter, r *http.Request) {
	usage := Usage{Days: f.Days}
	err := f.Pool.QueryRow(r.Context(), "SELECT count(*) FROM demos WHERE file_deleted_at IS NOT NULL").Scan(&usage.Removed)
	pages := s3.NewListObjectsV2Paginator(f.Storage, &s3.ListObjectsV2Input{Bucket: aws.String(f.Bucket)})
	for err == nil && pages.HasMorePages() {
		var page *s3.ListObjectsV2Output
		if page, err = pages.NextPage(r.Context()); err != nil {
			break
		}
		for _, object := range page.Contents {
			room := &usage.Images
			switch key := aws.ToString(object.Key); {
			case strings.HasPrefix(key, "uploads/"):
				room = &usage.Demos
			case strings.HasPrefix(key, "replays/"):
				room = &usage.Replays
			}
			room.Files++
			room.Bytes += aws.ToInt64(object.Size)
		}
	}
	if err != nil {
		log.Printf("failed to measure the storage: %v", err)
		http.Error(w, "failed to measure the storage", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(usage); err != nil {
		log.Printf("failed to write the storage usage: %v", err)
	}
}
