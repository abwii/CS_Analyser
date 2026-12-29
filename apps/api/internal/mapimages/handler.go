package mapimages

import (
	"errors"
	"io"
	"log"
	"net/http"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// NewImageHandler serves an image of the game: the radar of a map, its lower
// level, or its photo. Anyone can read them, as they say nothing of a player.
func NewImageHandler(pool *pgxpool.Pool, store Store, bucket string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var key, contentType string
		err := pool.QueryRow(
			r.Context(),
			"SELECT image_key, content_type FROM game_map_images WHERE map_name = $1 AND kind = $2",
			r.PathValue("name"), r.PathValue("kind"),
		).Scan(&key, &contentType)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "no such image", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("failed to look up a map image: %v", err)
			http.Error(w, "failed to load image", http.StatusInternalServerError)
			return
		}

		object, err := store.GetObject(r.Context(), &s3.GetObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
		if err != nil {
			log.Printf("failed to fetch map image %s: %v", key, err)
			http.Error(w, "failed to load image", http.StatusInternalServerError)
			return
		}
		defer object.Body.Close()

		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Cache-Control", "public, max-age=86400")
		if _, err := io.Copy(w, object.Body); err != nil {
			log.Printf("failed to stream map image %s: %v", key, err)
		}
	}
}
