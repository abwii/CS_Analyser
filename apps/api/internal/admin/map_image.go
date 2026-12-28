package admin

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const maxMapImageSize = 8 << 20 // 8 MiB

var ErrUnsupportedImageType = errors.New("unsupported image type: expected png, jpeg or webp")

// S3ImageStore is the subset of *s3.Client the map radar image endpoints
// need: upload a new image, serve it back, and delete the previous one when
// replaced.
type S3ImageStore interface {
	PutObject(ctx context.Context, params *s3.PutObjectInput, optFns ...func(*s3.Options)) (*s3.PutObjectOutput, error)
	GetObject(ctx context.Context, params *s3.GetObjectInput, optFns ...func(*s3.Options)) (*s3.GetObjectOutput, error)
	DeleteObject(ctx context.Context, params *s3.DeleteObjectInput, optFns ...func(*s3.Options)) (*s3.DeleteObjectOutput, error)
}

// detectImageContentType sniffs the magic bytes of common web image formats.
// Unlike http.DetectContentType (which accepts anything and falls back to
// application/octet-stream), this rejects non-image uploads outright.
func detectImageContentType(data []byte) (string, error) {
	switch {
	case bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")):
		return "image/png", nil
	case bytes.HasPrefix(data, []byte{0xFF, 0xD8, 0xFF}):
		return "image/jpeg", nil
	case len(data) >= 12 && bytes.Equal(data[0:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP")):
		return "image/webp", nil
	default:
		return "", ErrUnsupportedImageType
	}
}

// imageColumns returns where the image of the requested level is recorded.
func imageColumns(r *http.Request) (key, contentType string) {
	if r.URL.Query().Get("level") == "lower" {
		return "lower_image_key", "lower_image_content_type"
	}
	return "image_key", "image_content_type"
}

// NewUploadMapImageHandler stores a map's radar image in S3 and records its
// key (and sniffed content type) on the competitive_maps row. The previous
// image, if any, is deleted so replacing a map's radar image doesn't leave
// orphaned objects behind.
func NewUploadMapImageHandler(pool *pgxpool.Pool, s3Client S3ImageStore, bucket, publicBaseURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid map id", http.StatusBadRequest)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxMapImageSize)
		reader, err := r.MultipartReader()
		if err != nil {
			http.Error(w, "invalid multipart request", http.StatusBadRequest)
			return
		}

		var data []byte
		for {
			part, partErr := reader.NextPart()
			if partErr == io.EOF {
				break
			}
			if partErr != nil {
				http.Error(w, "failed to read multipart data", http.StatusBadRequest)
				return
			}
			if part.FormName() != "file" {
				part.Close()
				continue
			}
			data, err = io.ReadAll(part)
			part.Close()
			if err != nil {
				http.Error(w, "image exceeds the 8 MiB limit or failed to read", http.StatusBadRequest)
				return
			}
			break
		}

		if len(data) == 0 {
			http.Error(w, "missing file field", http.StatusBadRequest)
			return
		}

		contentType, err := detectImageContentType(data)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		keyColumn, contentTypeColumn := imageColumns(r)
		var previousKey *string
		if err := pool.QueryRow(r.Context(), "SELECT "+keyColumn+" FROM competitive_maps WHERE id = $1", id).Scan(&previousKey); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				http.Error(w, "map not found", http.StatusNotFound)
				return
			}
			log.Printf("failed to load map before image upload: %v", err)
			http.Error(w, "failed to upload image", http.StatusInternalServerError)
			return
		}

		key, err := generateMapImageKey(id, contentType)
		if err != nil {
			log.Printf("failed to generate map image key: %v", err)
			http.Error(w, "failed to upload image", http.StatusInternalServerError)
			return
		}

		if _, err := s3Client.PutObject(r.Context(), &s3.PutObjectInput{
			Bucket:      aws.String(bucket),
			Key:         aws.String(key),
			Body:        bytes.NewReader(data),
			ContentType: aws.String(contentType),
		}); err != nil {
			log.Printf("failed to upload map image: %v", err)
			http.Error(w, "failed to upload image", http.StatusInternalServerError)
			return
		}

		row, err := scanMapRow(pool.QueryRow(
			r.Context(),
			"UPDATE competitive_maps SET "+keyColumn+" = $1, "+contentTypeColumn+" = $2 WHERE id = $3 RETURNING "+mapColumns,
			key,
			contentType,
			id,
		).Scan)
		if err != nil {
			log.Printf("failed to record map image: %v", err)
			http.Error(w, "failed to upload image", http.StatusInternalServerError)
			return
		}

		if previousKey != nil && *previousKey != "" && *previousKey != key {
			if _, err := s3Client.DeleteObject(r.Context(), &s3.DeleteObjectInput{
				Bucket: aws.String(bucket),
				Key:    aws.String(*previousKey),
			}); err != nil {
				log.Printf("failed to delete previous map image %s: %v", *previousKey, err)
			}
		}

		writeJSON(w, row.toCompetitiveMap(publicBaseURL))
	}
}

func generateMapImageKey(mapID int64, contentType string) (string, error) {
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}

	ext := ".png"
	switch contentType {
	case "image/jpeg":
		ext = ".jpg"
	case "image/webp":
		ext = ".webp"
	}

	return fmt.Sprintf("maps/%d-%s%s", mapID, hex.EncodeToString(buf), ext), nil
}

// NewMapImageHandler streams a map's radar image back from S3. It is
// deliberately registered outside /admin/ (unauthenticated) since radar
// images are displayed on the public player profile page.
func NewMapImageHandler(pool *pgxpool.Pool, s3Client S3ImageStore, bucket string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid map id", http.StatusBadRequest)
			return
		}

		keyColumn, contentTypeColumn := imageColumns(r)
		var key, contentType *string
		err = pool.QueryRow(r.Context(), "SELECT "+keyColumn+", "+contentTypeColumn+" FROM competitive_maps WHERE id = $1", id).
			Scan(&key, &contentType)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				http.Error(w, "map not found", http.StatusNotFound)
				return
			}
			log.Printf("failed to load map image: %v", err)
			http.Error(w, "failed to load image", http.StatusInternalServerError)
			return
		}
		if key == nil || *key == "" {
			http.Error(w, "map has no radar image", http.StatusNotFound)
			return
		}

		object, err := s3Client.GetObject(r.Context(), &s3.GetObjectInput{Bucket: aws.String(bucket), Key: aws.String(*key)})
		if err != nil {
			log.Printf("failed to fetch map image %s: %v", *key, err)
			http.Error(w, "failed to load image", http.StatusInternalServerError)
			return
		}
		defer object.Body.Close()

		if contentType != nil && *contentType != "" {
			w.Header().Set("Content-Type", *contentType)
		}
		w.Header().Set("Cache-Control", "public, max-age=86400")
		if _, err := io.Copy(w, object.Body); err != nil {
			log.Printf("failed to stream map image %s: %v", *key, err)
		}
	}
}
