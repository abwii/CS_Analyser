package upload

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

const (
	// PartSize is how much of a demo goes in each part, before compression.
	PartSize = 16 << 20
	// maxPartSize leaves room for a part that compression makes a little larger.
	maxPartSize = PartSize + 1<<16
	// maxDemoSize is well above the longest matches.
	maxDemoSize = 2 << 30
	// maxOpenUploads keeps someone from filling the storage with parts.
	maxOpenUploads  = 30
	maxStartSize    = 4 << 10
	maxNameLength   = 255
	keepUnfinished  = 48 * time.Hour
	cleanEvery      = time.Hour
	cleanAtOnce     = 100
	gzipContentType = "application/gzip"
)

var extensions = []string{".dem", ".zst", ".gz", ".zip", ".7z"}

// PartStore is the part of S3 that takes a file in several pieces.
type PartStore interface {
	CreateMultipartUpload(ctx context.Context, params *s3.CreateMultipartUploadInput, optFns ...func(*s3.Options)) (*s3.CreateMultipartUploadOutput, error)
	UploadPart(ctx context.Context, params *s3.UploadPartInput, optFns ...func(*s3.Options)) (*s3.UploadPartOutput, error)
	CompleteMultipartUpload(ctx context.Context, params *s3.CompleteMultipartUploadInput, optFns ...func(*s3.Options)) (*s3.CompleteMultipartUploadOutput, error)
	AbortMultipartUpload(ctx context.Context, params *s3.AbortMultipartUploadInput, optFns ...func(*s3.Options)) (*s3.AbortMultipartUploadOutput, error)
}

// Parts takes demos in several pieces, which can be sent again one by one.
type Parts struct {
	*Handler
	Pool  *pgxpool.Pool
	Store PartStore
}

type startInput struct {
	FileName string `json:"fileName"`
	Size     int64  `json:"size"`
	// Gzip tells that each part is compressed on its own. Put end to end, they
	// make a valid gzip file.
	Gzip      bool      `json:"gzip"`
	PlayedAt  time.Time `json:"playedAt"`
	MatchType string    `json:"matchType"`
	TeamID    string    `json:"teamId"`
	SeasonID  string    `json:"seasonId"`
}

// Progress tells what is left to send.
type Progress struct {
	ID       string `json:"id"`
	PartSize int    `json:"partSize"`
	Parts    int    `json:"parts"`
	// Received are the numbers of the parts already there, from 1.
	Received []int `json:"received"`
}

func (i startInput) validate() error {
	switch {
	case i.FileName == "" || utf8.RuneCountInString(i.FileName) > maxNameLength:
		return errors.New("the name of the file takes 1 to 255 characters")
	case !slices.Contains(extensions, strings.ToLower(filepath.Ext(i.FileName))):
		return errors.New("expected a .dem demo, or a .zst, .gz, .zip or .7z archive of one")
	case i.Size <= 0 || i.Size > maxDemoSize:
		return errors.New("a demo weighs up to 2 GB")
	case !matchtype.Valid(i.MatchType):
		return matchtype.ErrInvalid
	case i.PlayedAt.IsZero():
		return errors.New("the date of the match is required")
	case len(i.SeasonID) > maxFieldSize:
		return errors.New("invalid season id")
	}
	return nil
}

// Start opens an upload.
func (p Parts) Start(w http.ResponseWriter, r *http.Request) {
	var input startInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxStartSize)).Decode(&input); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if err := p.applyDestination(r.Context(), &input); err != nil {
		failPart(w, "failed to start the upload", err)
		return
	}
	if err := input.validate(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	teamID, ok := p.AuthorizeTeam(w, r, input.TeamID)
	if !ok {
		return
	}
	ctx, owner := r.Context(), access.FromContext(r.Context()).DemoFilter()
	var open int
	if err := p.Pool.QueryRow(
		ctx, "SELECT count(*) FROM part_uploads WHERE steamid IS NOT DISTINCT FROM $1 AND completed_at IS NULL", owner,
	).Scan(&open); err != nil {
		failPart(w, "failed to start the upload", err)
		return
	}
	if open >= maxOpenUploads {
		http.Error(w, "too many uploads were left unfinished, try again tomorrow", http.StatusTooManyRequests)
		return
	}

	name, contentType := input.FileName, "application/octet-stream"
	if input.Gzip {
		name, contentType = name+".gz", gzipContentType
	}
	key, err := GenerateKey(name)
	if err != nil {
		failPart(w, "failed to start the upload", err)
		return
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		failPart(w, "failed to start the upload", err)
		return
	}
	created, err := p.Store.CreateMultipartUpload(ctx, &s3.CreateMultipartUploadInput{Bucket: aws.String(p.Bucket), Key: aws.String(key), ContentType: aws.String(contentType)})
	if err != nil {
		failPart(w, "failed to start the upload", err)
		return
	}
	progress := Progress{ID: hex.EncodeToString(random), PartSize: PartSize, Parts: int((input.Size + PartSize - 1) / PartSize), Received: []int{}}
	if _, err := p.Pool.Exec(
		ctx,
		`INSERT INTO part_uploads (id, steamid, s3_bucket, s3_key, s3_upload_id, part_count, file_name, played_at, match_type, team_id, season_id)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
		progress.ID, owner, p.Bucket, key, created.UploadId, progress.Parts, input.FileName, input.PlayedAt, input.MatchType, teamID, input.SeasonID,
	); err != nil {
		if abortErr := p.abort(context.WithoutCancel(ctx), p.Bucket, key, aws.ToString(created.UploadId)); abortErr != nil {
			log.Printf("failed to cancel an upload: %v", abortErr)
		}
		failPart(w, "failed to start the upload", err)
		return
	}
	writePart(w, http.StatusCreated, progress)
}

type partUpload struct {
	id, uploadID string
	parts        int
	completed    bool
	Upload
}

const selectPartUpload = `SELECT id, s3_upload_id, part_count, completed_at IS NOT NULL, s3_bucket, s3_key, file_name, played_at, match_type, team_id, season_id
	FROM part_uploads WHERE id = $1 AND steamid IS NOT DISTINCT FROM $2`

type querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// find reads an upload of the viewer. It writes the error response itself when
// it returns false.
func (p Parts) find(w http.ResponseWriter, r *http.Request, db querier) (partUpload, bool) {
	var u partUpload
	err := db.QueryRow(r.Context(), selectPartUpload, r.PathValue("id"), access.FromContext(r.Context()).DemoFilter()).Scan(
		&u.id, &u.uploadID, &u.parts, &u.completed, &u.Bucket, &u.Key, &u.FileName, &u.PlayedAt, &u.MatchType, &u.TeamID, &u.SeasonID,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		http.Error(w, "upload not found", http.StatusNotFound)
		return u, false
	}
	if err != nil {
		failPart(w, "failed to load the upload", err)
		return u, false
	}
	return u, true
}

// Get tells which parts are already there, to go on with an upload.
func (p Parts) Get(w http.ResponseWriter, r *http.Request) {
	found, ok := p.find(w, r, p.Pool)
	if !ok {
		return
	}
	progress := Progress{ID: found.id, PartSize: PartSize, Parts: found.parts}
	err := p.Pool.QueryRow(
		r.Context(), "SELECT coalesce(array_agg(number ORDER BY number), '{}') FROM part_upload_parts WHERE upload_id = $1", found.id,
	).Scan(&progress.Received)
	if err != nil {
		failPart(w, "failed to load the upload", err)
		return
	}
	writePart(w, http.StatusOK, progress)
}

// Put stores a part. Sending it again replaces it.
func (p Parts) Put(w http.ResponseWriter, r *http.Request) {
	found, ok := p.find(w, r, p.Pool)
	if !ok {
		return
	}
	number, err := strconv.Atoi(r.PathValue("number"))
	if err != nil || number < 1 || number > found.parts {
		http.Error(w, "unknown part", http.StatusBadRequest)
		return
	}
	if found.completed {
		http.Error(w, "this upload is over", http.StatusConflict)
		return
	}
	// S3 has to know the size and the checksum of the part before its bytes.
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPartSize))
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge):
		http.Error(w, "the part is too large", http.StatusRequestEntityTooLarge)
		return
	case err != nil:
		// The connection was cut.
		http.Error(w, "the part did not arrive whole", http.StatusBadRequest)
		return
	case len(body) == 0:
		http.Error(w, "the part is empty", http.StatusBadRequest)
		return
	}
	stored, err := p.Store.UploadPart(r.Context(), &s3.UploadPartInput{
		Bucket: aws.String(found.Bucket), Key: aws.String(found.Key), UploadId: aws.String(found.uploadID),
		PartNumber: aws.Int32(int32(number)), Body: bytes.NewReader(body),
	})
	if err != nil {
		failPart(w, "failed to store the part", err)
		return
	}
	if _, err := p.Pool.Exec(
		r.Context(),
		"INSERT INTO part_upload_parts (upload_id, number, etag) VALUES ($1, $2, $3) ON CONFLICT (upload_id, number) DO UPDATE SET etag = excluded.etag",
		found.id, number, aws.ToString(stored.ETag),
	); err != nil {
		failPart(w, "failed to record the part", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Complete puts the parts together and sends the demo for parsing. It can be
// called again when its answer was lost.
func (p Parts) Complete(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	conn, err := p.Pool.Acquire(ctx)
	if err != nil {
		failPart(w, "failed to finish the upload", err)
		return
	}
	defer conn.Release()
	// One call at a time for each upload. A transaction would hide the record
	// of the demo from the worker, which can be faster than its end.
	const lock = "hashtextextended('part_upload ' || $1, 0)"
	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock("+lock+")", r.PathValue("id")); err != nil {
		failPart(w, "failed to finish the upload", err)
		return
	}
	defer func() {
		if _, err := conn.Exec(context.WithoutCancel(ctx), "SELECT pg_advisory_unlock("+lock+")", r.PathValue("id")); err != nil {
			// The lock goes with the connection.
			_ = conn.Conn().Close(context.WithoutCancel(ctx))
		}
	}()
	found, ok := p.find(w, r, conn)
	if !ok {
		return
	}
	if found.completed {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	rows, err := conn.Query(ctx, "SELECT number, etag FROM part_upload_parts WHERE upload_id = $1 ORDER BY number", found.id)
	if err != nil {
		failPart(w, "failed to finish the upload", err)
		return
	}
	parts, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (types.CompletedPart, error) {
		var part types.CompletedPart
		err := row.Scan(&part.PartNumber, &part.ETag)
		return part, err
	})
	if err != nil {
		failPart(w, "failed to finish the upload", err)
		return
	}
	if len(parts) != found.parts {
		http.Error(w, fmt.Sprintf("%d of %d parts are missing", found.parts-len(parts), found.parts), http.StatusConflict)
		return
	}
	_, err = p.Store.CompleteMultipartUpload(ctx, &s3.CompleteMultipartUploadInput{
		Bucket: aws.String(found.Bucket), Key: aws.String(found.Key), UploadId: aws.String(found.uploadID),
		MultipartUpload: &types.CompletedMultipartUpload{Parts: parts},
	})
	// The file is already whole when a first call stopped after this step.
	var gone *types.NoSuchUpload
	if err != nil && !errors.As(err, &gone) {
		failPart(w, "failed to finish the upload", err)
		return
	}
	if err := record(ctx, conn, found.Upload); err != nil {
		failPart(w, "failed to finish the upload", err)
		return
	}
	if err := p.Enqueue(ctx, found.Bucket, found.Key); err != nil {
		failPart(w, "failed to finish the upload", err)
		return
	}
	if _, err := conn.Exec(ctx, "UPDATE part_uploads SET completed_at = now() WHERE id = $1", found.id); err != nil {
		failPart(w, "failed to finish the upload", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Delete gives an upload up.
func (p Parts) Delete(w http.ResponseWriter, r *http.Request) {
	found, ok := p.find(w, r, p.Pool)
	if !ok {
		return
	}
	if err := p.forget(r.Context(), found); err != nil {
		failPart(w, "failed to cancel the upload", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ForgetAll removes what someone was sending.
func (p Parts) ForgetAll(ctx context.Context, steamID int64) error {
	for {
		found, err := p.forgetEach(ctx, "steamid = $1", steamID)
		if err != nil || found < cleanAtOnce {
			return err
		}
	}
}

func (p Parts) forget(ctx context.Context, u partUpload) error {
	if !u.completed {
		if err := p.abort(ctx, u.Bucket, u.Key, u.uploadID); err != nil {
			return err
		}
	}
	_, err := p.Pool.Exec(ctx, "DELETE FROM part_uploads WHERE id = $1", u.id)
	return err
}

func (p Parts) abort(ctx context.Context, bucket, key, uploadID string) error {
	_, err := p.Store.AbortMultipartUpload(ctx, &s3.AbortMultipartUploadInput{Bucket: aws.String(bucket), Key: aws.String(key), UploadId: aws.String(uploadID)})
	var gone *types.NoSuchUpload
	if errors.As(err, &gone) {
		return nil
	}
	return err
}

// Clean removes the uploads nobody finished until the context ends: their parts
// take room, and are not listed anywhere.
func (p Parts) Clean(ctx context.Context) {
	for {
		if err := p.cleanOnce(ctx, time.Now().Add(-keepUnfinished)); err != nil && ctx.Err() == nil {
			log.Printf("failed to remove unfinished uploads: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(cleanEvery):
		}
	}
}

func (p Parts) cleanOnce(ctx context.Context, before time.Time) error {
	_, err := p.forgetEach(ctx, "created_at < $1", before)
	return err
}

// forgetEach removes some of the uploads that meet a condition, and tells how
// many it found.
func (p Parts) forgetEach(ctx context.Context, condition string, argument any) (int, error) {
	rows, err := p.Pool.Query(
		ctx,
		"SELECT id, s3_upload_id, completed_at IS NOT NULL, s3_bucket, s3_key FROM part_uploads WHERE "+condition+" ORDER BY created_at LIMIT $2",
		argument, cleanAtOnce,
	)
	if err != nil {
		return 0, err
	}
	found, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (partUpload, error) {
		var u partUpload
		err := row.Scan(&u.id, &u.uploadID, &u.completed, &u.Bucket, &u.Key)
		return u, err
	})
	if err != nil {
		return 0, err
	}
	var failures []error
	for _, u := range found {
		failures = append(failures, p.forget(ctx, u))
	}
	return len(found), errors.Join(failures...)
}

func failPart(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}

func writePart(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		log.Printf("failed to write the progress of an upload: %v", err)
	}
}
