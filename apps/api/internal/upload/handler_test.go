package upload

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/sqs"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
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

// teamRole makes everyone the coach of team 1, a player of team 2 and a
// stranger to the others.
func teamRole(_ context.Context, viewer access.Viewer, teamID int64) (access.Role, error) {
	switch {
	case viewer.Admin:
		return access.Captain, nil
	case teamID == 1:
		return access.Coach, nil
	case teamID == 2:
		return access.Player, nil
	}
	return "", access.ErrNoAccess
}

type fakeRecorder struct {
	recorded []Upload
}

func (f *fakeRecorder) Record(_ context.Context, upload Upload) error {
	f.recorded = append(f.recorded, upload)
	return nil
}

func TestPublishForParsingUploadsAndPublishes(t *testing.T) {
	uploader := &fakeUploader{}
	sqsClient := &fakeSQSPublisher{}
	handler := NewHandler(uploader, sqsClient, &fakeRecorder{}, teamRole, "test-bucket", "test-queue")

	msg, err := handler.PublishForParsing(context.Background(), Upload{Key: "uploads/abc.dem"}, bytes.NewReader([]byte("demo bytes")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if msg.Bucket != "test-bucket" || msg.Key != "uploads/abc.dem" {
		t.Fatalf("unexpected message: %+v", msg)
	}
	if string(uploader.uploaded) != "demo bytes" {
		t.Fatalf("unexpected uploaded body: %s", uploader.uploaded)
	}
	if sqsClient.sent == nil {
		t.Fatal("expected an sqs message to be sent")
	}

	var sentMsg Message
	if err := json.Unmarshal([]byte(*sqsClient.sent.MessageBody), &sentMsg); err != nil {
		t.Fatalf("failed to decode sent sqs body: %v", err)
	}
	if sentMsg != msg {
		t.Fatalf("sqs message body %+v does not match returned message %+v", sentMsg, msg)
	}
}

func TestPublishForParsingReturnsErrorOnS3Failure(t *testing.T) {
	uploader := &fakeUploader{err: errors.New("s3 down")}
	sqsClient := &fakeSQSPublisher{}
	handler := NewHandler(uploader, sqsClient, &fakeRecorder{}, teamRole, "test-bucket", "test-queue")

	_, err := handler.PublishForParsing(context.Background(), Upload{Key: "uploads/abc.dem"}, bytes.NewReader(nil))
	if err == nil {
		t.Fatal("expected an error")
	}
	if sqsClient.sent != nil {
		t.Fatal("sqs should not be called when the s3 upload fails")
	}
}

func TestPublishForParsingReturnsErrorOnSQSFailure(t *testing.T) {
	uploader := &fakeUploader{}
	sqsClient := &fakeSQSPublisher{err: errors.New("sqs down")}
	handler := NewHandler(uploader, sqsClient, &fakeRecorder{}, teamRole, "test-bucket", "test-queue")

	_, err := handler.PublishForParsing(context.Background(), Upload{Key: "uploads/abc.dem"}, bytes.NewReader(nil))
	if err == nil {
		t.Fatal("expected an error")
	}
}

func multipartUploadRequest(t *testing.T, fieldName, fileName string, content []byte, fields ...string) *http.Request {
	t.Helper()
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)
	for i := 0; i < len(fields); i += 2 {
		if err := writer.WriteField(fields[i], fields[i+1]); err != nil {
			t.Fatal(err)
		}
	}
	part, err := writer.CreateFormFile(fieldName, fileName)
	if err != nil {
		t.Fatalf("failed to create form file: %v", err)
	}
	if _, err := part.Write(content); err != nil {
		t.Fatalf("failed to write form file content: %v", err)
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("failed to close multipart writer: %v", err)
	}

	req := httptest.NewRequest(http.MethodPost, "/upload", &buf)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	return req.WithContext(access.WithViewer(req.Context(), access.Viewer{Admin: true}))
}

func TestServeHTTPUploadsFileAndReturnsMessage(t *testing.T) {
	uploader := &fakeUploader{}
	sqsClient := &fakeSQSPublisher{}
	handler := NewHandler(uploader, sqsClient, &fakeRecorder{}, teamRole, "test-bucket", "test-queue")

	req := multipartUploadRequest(t, "file", "match.dem", []byte("demo bytes"))
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, req)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", recorder.Code, recorder.Body.String())
	}

	var msg Message
	if err := json.Unmarshal(recorder.Body.Bytes(), &msg); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	if msg.Bucket != "test-bucket" {
		t.Fatalf("unexpected bucket: %s", msg.Bucket)
	}
	if string(uploader.uploaded) != "demo bytes" {
		t.Fatalf("unexpected uploaded body: %s", uploader.uploaded)
	}
}

func TestServeHTTPRejectsMissingFileField(t *testing.T) {
	uploader := &fakeUploader{}
	sqsClient := &fakeSQSPublisher{}
	handler := NewHandler(uploader, sqsClient, &fakeRecorder{}, teamRole, "test-bucket", "test-queue")

	req := multipartUploadRequest(t, "not-file", "match.dem", []byte("demo bytes"))
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, req)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", recorder.Code)
	}
}

func TestServeHTTPRejectsNonPostMethod(t *testing.T) {
	handler := NewHandler(&fakeUploader{}, &fakeSQSPublisher{}, &fakeRecorder{}, teamRole, "test-bucket", "test-queue")

	req := httptest.NewRequest(http.MethodGet, "/upload", nil)
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, req)

	if recorder.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405, got %d", recorder.Code)
	}
}

func TestGenerateKeyPreservesExtension(t *testing.T) {
	key, err := GenerateKey("match.dem")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !bytes.HasPrefix([]byte(key), []byte("uploads/")) {
		t.Fatalf("expected key to start with uploads/, got %s", key)
	}
	if key[len(key)-4:] != ".dem" {
		t.Fatalf("expected key to preserve .dem extension, got %s", key)
	}
}

func TestServeHTTPRecordsTheMatchDetails(t *testing.T) {
	recorder := &fakeRecorder{}
	handler := NewHandler(&fakeUploader{}, &fakeSQSPublisher{}, recorder, teamRole, "test-bucket", "test-queue")
	send := func(fields ...string) int {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, multipartUploadRequest(t, "file", "match.dem", []byte("demo"), fields...))
		return response.Code
	}

	if code := send("playedAt", "2026-01-11T19:00:00Z", "matchType", "scrim"); code != http.StatusOK {
		t.Fatalf("expected 200, got %d", code)
	}
	saved := recorder.recorded[0]
	if saved.FileName != "match.dem" || saved.MatchType != "scrim" || saved.PlayedAt.Format(time.DateOnly) != "2026-01-11" ||
		saved.Bucket != "test-bucket" || saved.Key == "" {
		t.Errorf("unexpected upload: %+v", saved)
	}

	if code := send(); code != http.StatusOK || recorder.recorded[1].MatchType != "official" || recorder.recorded[1].PlayedAt.IsZero() {
		t.Errorf("unexpected defaults: %d %+v", code, recorder.recorded[1])
	}
	if send("playedAt", "yesterday") != http.StatusBadRequest || send("matchType", "friendly") != http.StatusBadRequest {
		t.Error("expected invalid details to be refused")
	}
}

func TestUploadsNeedATeamTheViewerManages(t *testing.T) {
	player := access.Viewer{SteamID: 7}
	cases := []struct {
		name, teamID string
		viewer       access.Viewer
		want         int
	}{
		{"coach", "1", player, http.StatusOK},
		{"player", "2", player, http.StatusForbidden},
		{"stranger", "3", player, http.StatusForbidden},
		{"no team", "", player, http.StatusBadRequest},
		{"bad team", "x", player, http.StatusBadRequest},
		{"administrator without a team", "", access.Viewer{Admin: true}, http.StatusOK},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var body bytes.Buffer
			form := multipart.NewWriter(&body)
			_ = form.WriteField("teamId", tc.teamID)
			file, _ := form.CreateFormFile("file", "match.dem")
			_, _ = file.Write([]byte("demo"))
			_ = form.Close()

			uploader := &fakeUploader{}
			recorder := &fakeRecorder{}
			req := httptest.NewRequest(http.MethodPost, "/upload", &body)
			req.Header.Set("Content-Type", form.FormDataContentType())
			req = req.WithContext(access.WithViewer(req.Context(), tc.viewer))
			response := httptest.NewRecorder()
			NewHandler(uploader, &fakeSQSPublisher{}, recorder, teamRole, "b", "q").ServeHTTP(response, req)

			if response.Code != tc.want {
				t.Fatalf("expected %d, got %d: %s", tc.want, response.Code, response.Body)
			}
			if (uploader.uploaded != nil) != (tc.want == http.StatusOK) {
				t.Fatal("the file must be stored only when the upload is accepted")
			}
			if tc.teamID == "1" && (len(recorder.recorded) != 1 || *recorder.recorded[0].TeamID != 1) {
				t.Fatalf("expected the team to be recorded, got %+v", recorder.recorded)
			}
		})
	}
}
