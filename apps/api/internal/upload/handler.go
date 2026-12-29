package upload

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strconv"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/sqs"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

type S3Uploader interface {
	//nolint:staticcheck // feature/s3/transfermanager replacement is still pre-1.0 (v0.5.x); revisit once stable, see #59
	Upload(ctx context.Context, input *s3.PutObjectInput, opts ...func(*manager.Uploader)) (*manager.UploadOutput, error)
}

type SQSPublisher interface {
	SendMessage(ctx context.Context, input *sqs.SendMessageInput, opts ...func(*sqs.Options)) (*sqs.SendMessageOutput, error)
}

// TeamRoleFunc returns what someone can do in a team.
type TeamRoleFunc func(ctx context.Context, viewer access.Viewer, teamID int64) (access.Role, error)

type Handler struct {
	Uploader  S3Uploader
	SQSClient SQSPublisher
	Recorder  Recorder
	TeamRole  TeamRoleFunc
	Bucket    string
	QueueURL  string
}

func NewHandler(uploader S3Uploader, sqsClient SQSPublisher, recorder Recorder, teamRole TeamRoleFunc, bucket, queueURL string) *Handler {
	return &Handler{
		Uploader:  uploader,
		SQSClient: sqsClient,
		Recorder:  recorder,
		TeamRole:  teamRole,
		Bucket:    bucket,
		QueueURL:  queueURL,
	}
}

// maxFieldSize bounds the text fields sent along with the file.
const maxFieldSize = 64

type Message struct {
	Bucket string `json:"bucket"`
	Key    string `json:"key"`
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	reader, err := r.MultipartReader()
	if err != nil {
		http.Error(w, "invalid multipart request", http.StatusBadRequest)
		return
	}

	fields := uploadFields{playedAt: time.Now(), matchType: matchtype.Official}
	var sent *Message

	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			http.Error(w, "failed to read multipart data", http.StatusBadRequest)
			return
		}

		if part.FormName() != "file" {
			err := fields.read(part)
			part.Close()
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			continue
		}

		// Checked before reading the file, which may weigh hundreds of megabytes.
		teamID, ok := h.AuthorizeTeam(w, r, fields.teamID)
		if !ok {
			part.Close()
			return
		}
		upload := Upload{FileName: part.FileName(), PlayedAt: fields.playedAt, MatchType: fields.matchType, TeamID: teamID, SeasonID: fields.seasonID}
		upload.Key, err = GenerateKey(part.FileName())
		if err != nil {
			part.Close()
			http.Error(w, "failed to generate object key", http.StatusInternalServerError)
			return
		}

		message, err := h.PublishForParsing(r.Context(), upload, part)
		part.Close()
		if err != nil {
			log.Printf("%v", err)
			http.Error(w, "failed to process upload", http.StatusInternalServerError)
			return
		}
		sent = &message

		break
	}

	if sent == nil {
		http.Error(w, "missing file field", http.StatusBadRequest)
		return
	}

	body, err := json.Marshal(sent)
	if err != nil {
		http.Error(w, "failed to encode message", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	if _, err := w.Write(body); err != nil {
		log.Printf("failed to write response: %v", err)
	}
}

// AuthorizeTeam checks that the viewer can add demos to a team. Only an
// administrator can leave the team out. It writes the error response itself
// when it returns false.
func (h *Handler) AuthorizeTeam(w http.ResponseWriter, r *http.Request, rawTeamID string) (teamID *int64, ok bool) {
	viewer := access.FromContext(r.Context())
	if rawTeamID == "" {
		if !viewer.Admin {
			http.Error(w, "choose the team this demo is for", http.StatusBadRequest)
		}
		return nil, viewer.Admin
	}
	id, err := strconv.ParseInt(rawTeamID, 10, 64)
	if err != nil {
		http.Error(w, "invalid team id", http.StatusBadRequest)
		return nil, false
	}
	role, err := h.TeamRole(r.Context(), viewer, id)
	if err != nil && !errors.Is(err, access.ErrNoAccess) {
		log.Printf("failed to check team access: %v", err)
		http.Error(w, "failed to check access", http.StatusInternalServerError)
		return nil, false
	}
	if !role.CanManage() {
		http.Error(w, "only captains and coaches can add demos to a team", http.StatusForbidden)
		return nil, false
	}
	return &id, true
}

// uploadFields are the text fields of the form, which come before the file.
type uploadFields struct {
	playedAt  time.Time
	matchType string
	teamID    string
	seasonID  string
}

func (f *uploadFields) read(part *multipart.Part) error {
	raw, err := io.ReadAll(io.LimitReader(part, maxFieldSize))
	if err != nil {
		return errors.New("failed to read multipart data")
	}
	value := string(raw)
	switch part.FormName() {
	case "teamId":
		f.teamID = value
	case "seasonId":
		f.seasonID = value
	case "matchType":
		if !matchtype.Valid(value) {
			return matchtype.ErrInvalid
		}
		f.matchType = value
	case "playedAt":
		playedAt, err := time.Parse(time.RFC3339, value)
		if err != nil {
			return errors.New("playedAt must be an RFC 3339 date")
		}
		f.playedAt = playedAt
	}
	return nil
}

// PublishForParsing uploads body to S3 under the upload's key, records it and
// publishes an SQS message pointing the Rust worker at it. Shared by the multipart upload
// endpoint and anything else that ingests a demo file (e.g. a FACEIT demo
// URL downloaded server-side).
func (h *Handler) PublishForParsing(ctx context.Context, upload Upload, body io.Reader) (Message, error) {
	upload.Bucket = h.Bucket
	_, err := h.Uploader.Upload(ctx, &s3.PutObjectInput{
		Bucket: aws.String(h.Bucket),
		Key:    aws.String(upload.Key),
		Body:   body,
	})
	if err != nil {
		return Message{}, fmt.Errorf("s3 upload failed: %w", err)
	}

	if err := h.Recorder.Record(ctx, upload); err != nil {
		return Message{}, fmt.Errorf("failed to record upload: %w", err)
	}
	if err := h.Enqueue(ctx, h.Bucket, upload.Key); err != nil {
		return Message{}, err
	}
	return Message{Bucket: h.Bucket, Key: upload.Key}, nil
}

// Enqueue publishes the SQS message that makes the worker parse a stored demo.
func (h *Handler) Enqueue(ctx context.Context, bucket, key string) error {
	msgBody, err := json.Marshal(Message{Bucket: bucket, Key: key})
	if err != nil {
		return fmt.Errorf("failed to encode sqs message: %w", err)
	}

	_, err = h.SQSClient.SendMessage(ctx, &sqs.SendMessageInput{
		QueueUrl:    aws.String(h.QueueURL),
		MessageBody: aws.String(string(msgBody)),
	})
	if err != nil {
		return fmt.Errorf("sqs publish failed: %w", err)
	}

	return nil
}

func GenerateKey(filename string) (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	ext := filepath.Ext(filename)
	return fmt.Sprintf("uploads/%s%s", hex.EncodeToString(buf), ext), nil
}
