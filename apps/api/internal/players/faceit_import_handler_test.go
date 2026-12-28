package players

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/sqs"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/faceit"
	"github.com/wbach/cs-analyser/apps/api/internal/upload"
)

type fakeUploader struct {
	err      error
	uploaded []byte
}

//nolint:staticcheck // feature/s3/transfermanager replacement is still pre-1.0 (v0.5.x); revisit once stable, see #59
func (f *fakeUploader) Upload(_ context.Context, input *s3.PutObjectInput, _ ...func(*manager.Uploader)) (*manager.UploadOutput, error) {
	if f.err != nil {
		return nil, f.err
	}
	buf, err := io.ReadAll(input.Body)
	if err != nil {
		return nil, err
	}
	f.uploaded = buf
	return &manager.UploadOutput{}, nil
}

func adminOnly(context.Context, access.Viewer, int64) (access.Role, error) {
	return "", access.ErrNoAccess
}

type noRecorder struct{}

func (noRecorder) Record(context.Context, upload.Upload) error { return nil }

type fakeSQSPublisher struct {
	err  error
	sent *sqs.SendMessageInput
}

func (f *fakeSQSPublisher) SendMessage(_ context.Context, input *sqs.SendMessageInput, _ ...func(*sqs.Options)) (*sqs.SendMessageOutput, error) {
	if f.err != nil {
		return nil, f.err
	}
	f.sent = input
	return &sqs.SendMessageOutput{}, nil
}

func TestDemoURLFromMatchReturnsFirstURL(t *testing.T) {
	url, err := demoURLFromMatch(&faceit.MatchDetails{DemoURL: []string{"https://example.com/a.dem", "https://example.com/b.dem"}})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if url != "https://example.com/a.dem" {
		t.Fatalf("unexpected url: %s", url)
	}
}

func TestDemoURLFromMatchReturnsErrorWhenEmpty(t *testing.T) {
	if _, err := demoURLFromMatch(&faceit.MatchDetails{}); !errors.Is(err, ErrNoDemoAvailable) {
		t.Fatalf("expected ErrNoDemoAvailable, got %v", err)
	}
	if _, err := demoURLFromMatch(nil); !errors.Is(err, ErrNoDemoAvailable) {
		t.Fatalf("expected ErrNoDemoAvailable for nil details, got %v", err)
	}
}

func TestDownloadAndPublishDemoUploadsAndPublishes(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("demo bytes"))
	}))
	t.Cleanup(server.Close)

	uploader := &fakeUploader{}
	sqsClient := &fakeSQSPublisher{}
	uploadHandler := upload.NewHandler(uploader, sqsClient, noRecorder{}, adminOnly, "test-bucket", "test-queue")

	msg, err := downloadAndPublishDemo(context.Background(), uploadHandler, server.URL, "match-1", time.Now(), nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if msg.Bucket != "test-bucket" {
		t.Fatalf("unexpected bucket: %s", msg.Bucket)
	}
	if string(uploader.uploaded) != "demo bytes" {
		t.Fatalf("unexpected uploaded body: %s", uploader.uploaded)
	}
	if sqsClient.sent == nil {
		t.Fatal("expected an sqs message to be sent")
	}

	var sentMsg upload.Message
	if err := json.Unmarshal([]byte(*sqsClient.sent.MessageBody), &sentMsg); err != nil {
		t.Fatalf("failed to decode sent sqs body: %v", err)
	}
	if sentMsg != msg {
		t.Fatalf("sqs message body %+v does not match returned message %+v", sentMsg, msg)
	}
}

func TestDownloadAndPublishDemoReturnsErrorOnNonOKStatus(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	t.Cleanup(server.Close)

	uploadHandler := upload.NewHandler(&fakeUploader{}, &fakeSQSPublisher{}, noRecorder{}, adminOnly, "test-bucket", "test-queue")

	if _, err := downloadAndPublishDemo(context.Background(), uploadHandler, server.URL, "match-1", time.Now(), nil); err == nil {
		t.Fatal("expected an error")
	}
}

func TestNewFaceitImportHandlerReturns404WhenNoDemoAvailable(t *testing.T) {
	faceitServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"match_id":"match-1","demo_url":[]}`))
	}))
	t.Cleanup(faceitServer.Close)

	faceitClient := faceit.NewClientWithBaseURL("test-key", faceitServer.URL)
	uploadHandler := upload.NewHandler(&fakeUploader{}, &fakeSQSPublisher{}, noRecorder{}, adminOnly, "test-bucket", "test-queue")

	handler := NewFaceitImportHandler(faceitClient, uploadHandler)

	req := httptest.NewRequest(http.MethodPost, "/players/1/faceit-matches/match-1/import", nil)
	req.SetPathValue("matchId", "match-1")
	req = req.WithContext(access.WithViewer(req.Context(), access.Viewer{Admin: true}))
	recorder := httptest.NewRecorder()

	handler(recorder, req)

	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d: %s", recorder.Code, recorder.Body.String())
	}
}
