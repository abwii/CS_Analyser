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
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/sqs"

	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

type S3Uploader interface {
	//nolint:staticcheck // feature/s3/transfermanager replacement is still pre-1.0 (v0.5.x); revisit once stable, see #59
	Upload(ctx context.Context, input *s3.PutObjectInput, opts ...func(*manager.Uploader)) (*manager.UploadOutput, error)
}

type SQSPublisher interface {
	SendMessage(ctx context.Context, input *sqs.SendMessageInput, opts ...func(*sqs.Options)) (*sqs.SendMessageOutput, error)
}

type Handler struct {
	Uploader  S3Uploader
	SQSClient SQSPublisher
	Recorder  Recorder
	Bucket    string
	QueueURL  string
}

func NewHandler(uploader S3Uploader, sqsClient SQSPublisher, recorder Recorder, bucket, queueURL string) *Handler {
	return &Handler{
		Uploader:  uploader,
		SQSClient: sqsClient,
		Recorder:  recorder,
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

	upload := Upload{Bucket: h.Bucket, PlayedAt: time.Now(), MatchType: matchtype.Official}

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
			err := upload.readField(part)
			part.Close()
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			continue
		}

		upload.FileName = part.FileName()
		upload.Key, err = GenerateKey(part.FileName())
		if err != nil {
			part.Close()
			http.Error(w, "failed to generate object key", http.StatusInternalServerError)
			return
		}

		_, err = h.PublishForParsing(r.Context(), upload, part)
		part.Close()
		if err != nil {
			log.Printf("%v", err)
			http.Error(w, "failed to process upload", http.StatusInternalServerError)
			return
		}

		break
	}

	if upload.Key == "" {
		http.Error(w, "missing file field", http.StatusBadRequest)
		return
	}

	body, err := json.Marshal(Message{Bucket: h.Bucket, Key: upload.Key})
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

// readField reads one of the fields that must come before the file.
func (u *Upload) readField(part *multipart.Part) error {
	name := part.FormName()
	if name != "playedAt" && name != "matchType" {
		return nil
	}
	raw, err := io.ReadAll(io.LimitReader(part, maxFieldSize))
	if err != nil {
		return errors.New("failed to read multipart data")
	}
	value := string(raw)
	if name == "matchType" {
		if !matchtype.Valid(value) {
			return matchtype.ErrInvalid
		}
		u.MatchType = value
		return nil
	}
	playedAt, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return errors.New("playedAt must be an RFC 3339 date")
	}
	u.PlayedAt = playedAt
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
