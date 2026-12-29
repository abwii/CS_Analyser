package mapimages

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"log"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/image/draw"

	"github.com/wbach/cs-analyser/apps/api/internal/radar"
)

const (
	kindRadar = "radar"
	kindLower = "lower"
	kindPhoto = "photo"

	// How often to look for a map that has just appeared, in the pool or in a demo.
	lookEvery = 10 * time.Minute
	// How often to ask whether the images of a map changed.
	checkEvery = 24 * time.Hour

	maxImageSide = 4096
	photoWidth   = 640
	photoQuality = 82
)

// Store is where the images are kept.
type Store interface {
	PutObject(ctx context.Context, params *s3.PutObjectInput, optFns ...func(*s3.Options)) (*s3.PutObjectOutput, error)
	GetObject(ctx context.Context, params *s3.GetObjectInput, optFns ...func(*s3.Options)) (*s3.GetObjectOutput, error)
	DeleteObject(ctx context.Context, params *s3.DeleteObjectInput, optFns ...func(*s3.Options)) (*s3.DeleteObjectOutput, error)
}

// Importer keeps the images of the maps up to date with the game.
type Importer struct {
	pool   *pgxpool.Pool
	store  Store
	bucket string
	source source
	wake   chan struct{}
}

func NewImporter(pool *pgxpool.Pool, store Store, bucket, sourceURL string) *Importer {
	return &Importer{pool: pool, store: store, bucket: bucket, source: newSource(sourceURL), wake: make(chan struct{}, 1)}
}

// Wake makes the importer look for new maps without waiting.
func (i *Importer) Wake() {
	select {
	case i.wake <- struct{}{}:
	default:
	}
}

// Run imports the images in the background until the context ends. Nothing
// depends on it: without the images, a radar shows the ground players walked on.
func (i *Importer) Run(ctx context.Context) {
	for {
		if err := i.sync(ctx); err != nil && ctx.Err() == nil {
			log.Printf("failed to import the images of the maps: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-i.wake:
		case <-time.After(lookEvery):
		}
	}
}

// sync checks every map that is due. A map that fails stays due.
func (i *Importer) sync(ctx context.Context) error {
	due, err := i.dueMaps(ctx)
	if err != nil || len(due) == 0 {
		return err
	}
	listed, err := i.source.index(ctx)
	if err != nil {
		return err
	}
	var failures []error
	for _, name := range due {
		entry, known := listed.Maps[name]
		if known {
			err = i.importMap(ctx, name, entry)
		} else {
			err = i.markChecked(ctx, name)
		}
		if err != nil {
			failures = append(failures, fmt.Errorf("%s: %w", name, err))
		}
	}
	return errors.Join(failures...)
}

// dueMaps are the maps in use that were not checked lately.
func (i *Importer) dueMaps(ctx context.Context) ([]string, error) {
	rows, err := i.pool.Query(
		ctx,
		`SELECT used.name
		FROM (
			SELECT unnest($1::text[]) AS name
			UNION SELECT name FROM competitive_maps
			UNION SELECT map_name FROM demos WHERE map_name IS NOT NULL
		) used
		LEFT JOIN game_maps g ON g.name = used.name
		WHERE g.name IS NULL OR g.checked_at < $2
		ORDER BY used.name`,
		radar.KnownMaps(), time.Now().Add(-checkEvery),
	)
	if err != nil {
		return nil, err
	}
	names, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}
	valid := names[:0]
	for _, name := range names {
		if mapNamePattern.MatchString(name) {
			valid = append(valid, name)
		}
	}
	return valid, nil
}

type storedImage struct {
	Kind, Key, ContentType, Version, Path, ETag string
}

func (i *Importer) importMap(ctx context.Context, name string, entry indexEntry) error {
	previous, err := i.storedImages(ctx, name)
	if err != nil {
		return err
	}
	current := []storedImage{}
	for kind, file := range entry.images(name) {
		stored, err := i.importImage(ctx, name, kind, file, previous[kind])
		if err != nil {
			return err
		}
		current = append(current, stored)
	}
	if err := i.save(ctx, name, entry.Placement, current); err != nil {
		return err
	}

	for _, stored := range current {
		if previous[stored.Kind].Key == stored.Key {
			delete(previous, stored.Kind)
		}
	}
	for _, old := range previous {
		if _, err := i.store.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(i.bucket), Key: aws.String(old.Key)}); err != nil {
			log.Printf("failed to delete the previous map image %s: %v", old.Key, err)
		}
	}
	return nil
}

func (i *Importer) storedImages(ctx context.Context, name string) (map[string]storedImage, error) {
	rows, err := i.pool.Query(
		ctx,
		"SELECT kind, image_key, content_type, version, source_path, source_etag FROM game_map_images WHERE map_name = $1",
		name,
	)
	if err != nil {
		return nil, err
	}
	images, err := pgx.CollectRows(rows, pgx.RowToStructByPos[storedImage])
	if err != nil {
		return nil, err
	}
	byKind := make(map[string]storedImage, len(images))
	for _, stored := range images {
		byKind[stored.Kind] = stored
	}
	return byKind, nil
}

func (i *Importer) importImage(ctx context.Context, name, kind, file string, previous storedImage) (storedImage, error) {
	etag := ""
	if previous.Path == file {
		etag = previous.ETag
	}
	data, newETag, err := i.source.get(ctx, file, etag, maxImageSize)
	if err != nil {
		return storedImage{}, err
	}
	if data == nil {
		return previous, nil
	}

	if err := checkImage(data); err != nil {
		return storedImage{}, fmt.Errorf("%s: %w", file, err)
	}
	contentType, extension := "image/png", "png"
	if kind == kindPhoto {
		if data, err = shrinkPhoto(data); err != nil {
			return storedImage{}, fmt.Errorf("%s: %w", file, err)
		}
		contentType, extension = "image/jpeg", "jpg"
	}

	sum := sha256.Sum256(data)
	version := hex.EncodeToString(sum[:6])
	key := fmt.Sprintf("maps/game/%s-%s-%s.%s", name, kind, version, extension)
	if _, err := i.store.PutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(i.bucket),
		Key:         aws.String(key),
		Body:        bytes.NewReader(data),
		ContentType: aws.String(contentType),
	}); err != nil {
		return storedImage{}, fmt.Errorf("storing %s: %w", file, err)
	}
	return storedImage{Kind: kind, Key: key, ContentType: contentType, Version: version, Path: file, ETag: newETag}, nil
}

// checkImage refuses what is not a PNG image, or one too large to be decoded.
func checkImage(data []byte) error {
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return err
	}
	if config.Width > maxImageSide || config.Height > maxImageSide {
		return fmt.Errorf("image of %d by %d pixels is too large", config.Width, config.Height)
	}
	return nil
}

// shrinkPhoto makes a photo of a few megabytes light enough for a page.
func shrinkPhoto(data []byte) ([]byte, error) {
	photo, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	size := photo.Bounds()
	width := min(photoWidth, size.Dx())
	small := image.NewRGBA(image.Rect(0, 0, width, max(1, size.Dy()*width/size.Dx())))
	draw.CatmullRom.Scale(small, small.Bounds(), photo, size, draw.Src, nil)
	var out bytes.Buffer
	if err := jpeg.Encode(&out, small, &jpeg.Options{Quality: photoQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// markChecked is for a map the game does not have, such as one of the workshop.
func (i *Importer) markChecked(ctx context.Context, name string) error {
	_, err := i.pool.Exec(ctx, "INSERT INTO game_maps (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET checked_at = now()", name)
	return err
}

func (i *Importer) save(ctx context.Context, name string, place *placement, images []storedImage) error {
	var x, y, scale, lowerBelow *float64
	if place.valid() {
		x, y, scale, lowerBelow = place.PosX, place.PosY, place.Scale, place.lowerBelow()
	}
	return pgx.BeginFunc(ctx, i.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(
			ctx,
			`INSERT INTO game_maps (name, pos_x, pos_y, scale, lower_below) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (name) DO UPDATE SET pos_x = $2, pos_y = $3, scale = $4, lower_below = $5, checked_at = now()`,
			name, x, y, scale, lowerBelow,
		); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM game_map_images WHERE map_name = $1", name); err != nil {
			return err
		}
		for _, stored := range images {
			if _, err := tx.Exec(
				ctx,
				`INSERT INTO game_map_images (map_name, kind, image_key, content_type, version, source_path, source_etag)
				VALUES ($1, $2, $3, $4, $5, $6, $7)`,
				name, stored.Kind, stored.Key, stored.ContentType, stored.Version, stored.Path, stored.ETag,
			); err != nil {
				return err
			}
		}
		return nil
	})
}
