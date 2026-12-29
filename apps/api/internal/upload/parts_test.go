package upload

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

// fakeParts keeps the parts in memory, as S3 does.
type fakeParts struct {
	parts   map[int32]string
	file    string
	aborted int
	err     error
}

func (f *fakeParts) CreateMultipartUpload(context.Context, *s3.CreateMultipartUploadInput, ...func(*s3.Options)) (*s3.CreateMultipartUploadOutput, error) {
	f.parts = map[int32]string{}
	return &s3.CreateMultipartUploadOutput{UploadId: aws.String("s3-id")}, f.err
}

func (f *fakeParts) UploadPart(_ context.Context, input *s3.UploadPartInput, _ ...func(*s3.Options)) (*s3.UploadPartOutput, error) {
	if f.err != nil {
		return nil, f.err
	}
	body, err := io.ReadAll(input.Body)
	f.parts[*input.PartNumber] = string(body)
	return &s3.UploadPartOutput{ETag: aws.String("etag-" + string(body))}, err
}

func (f *fakeParts) CompleteMultipartUpload(_ context.Context, input *s3.CompleteMultipartUploadInput, _ ...func(*s3.Options)) (*s3.CompleteMultipartUploadOutput, error) {
	if f.file != "" {
		return nil, &types.NoSuchUpload{}
	}
	for _, part := range input.MultipartUpload.Parts {
		if *part.ETag != "etag-"+f.parts[*part.PartNumber] {
			return nil, fmt.Errorf("part %d has another etag", *part.PartNumber)
		}
		f.file += f.parts[*part.PartNumber]
	}
	return &s3.CompleteMultipartUploadOutput{}, nil
}

func (f *fakeParts) AbortMultipartUpload(context.Context, *s3.AbortMultipartUploadInput, ...func(*s3.Options)) (*s3.AbortMultipartUploadOutput, error) {
	f.aborted++
	return &s3.AbortMultipartUploadOutput{}, nil
}

func TestParts(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, "INSERT INTO teams (id, name) VALUES (1, 'Home'), (2, 'Others'), (3, 'Far')"); err != nil {
		t.Fatal(err)
	}
	store, queue := &fakeParts{}, &fakeSQSPublisher{}
	parts := Parts{Handler: NewHandler(nil, queue, Store{Pool: pool}, teamRole, "demos", "queue"), Pool: pool, Store: store}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /uploads", parts.Start)
	mux.HandleFunc("GET /uploads/{id}", parts.Get)
	mux.HandleFunc("PUT /uploads/{id}/parts/{number}", parts.Put)
	mux.HandleFunc("POST /uploads/{id}/complete", parts.Complete)
	mux.HandleFunc("DELETE /uploads/{id}", parts.Delete)
	call := func(method, path, body string, steamID int64) (int, string) {
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, request.WithContext(access.WithViewer(ctx, access.Viewer{SteamID: steamID})))
		return recorder.Code, recorder.Body.String()
	}
	start := func(name string, size int, teamID string) string {
		return fmt.Sprintf(`{"fileName":%q,"size":%d,"gzip":true,"playedAt":"2026-03-10T20:00:00Z","matchType":"scrim","teamId":%q,"seasonId":""}`, name, size, teamID)
	}

	for _, step := range []struct {
		name, body string
		want       int
	}{
		{"not a demo", start("notes.txt", 10, "1"), http.StatusBadRequest},
		{"empty", start("a.dem", 0, "1"), http.StatusBadRequest},
		{"too large", start("a.dem", maxDemoSize+1, "1"), http.StatusBadRequest},
		{"no team", start("a.dem", 10, ""), http.StatusBadRequest},
		{"a team as a player", start("a.dem", 10, "2"), http.StatusForbidden},
		{"a team of others", start("a.dem", 10, "3"), http.StatusForbidden},
	} {
		if code, body := call("POST", "/uploads", step.body, 10); code != step.want {
			t.Errorf("%s: got %d %s, want %d", step.name, code, body, step.want)
		}
	}

	code, body := call("POST", "/uploads", start("Match.dem", 2*PartSize+1, "1"), 10)
	var progress Progress
	if err := json.Unmarshal([]byte(body), &progress); err != nil || code != http.StatusCreated || progress.Parts != 3 || len(progress.Received) != 0 {
		t.Fatalf("got %d %s, want three parts to send", code, body)
	}
	path := "/uploads/" + progress.ID
	for _, step := range []struct {
		name, method, path, body string
		viewer                   int64
		want                     int
	}{
		{"someone else", "GET", path, "", 11, http.StatusNotFound},
		{"someone else sends", "PUT", path + "/parts/1", "x", 11, http.StatusNotFound},
		{"part 0", "PUT", path + "/parts/0", "x", 10, http.StatusBadRequest},
		{"part 4", "PUT", path + "/parts/4", "x", 10, http.StatusBadRequest},
		{"an empty part", "PUT", path + "/parts/1", "", 10, http.StatusBadRequest},
		{"a part too large", "PUT", path + "/parts/1", strings.Repeat("x", maxPartSize+1), 10, http.StatusRequestEntityTooLarge},
		{"the last part", "PUT", path + "/parts/3", "c", 10, http.StatusNoContent},
		{"the first", "PUT", path + "/parts/1", "?", 10, http.StatusNoContent},
		{"the first again", "PUT", path + "/parts/1", "a", 10, http.StatusNoContent},
		{"too early", "POST", path + "/complete", "", 10, http.StatusConflict},
	} {
		if code, body := call(step.method, step.path, step.body, step.viewer); code != step.want {
			t.Errorf("%s: got %d %s, want %d", step.name, code, body, step.want)
		}
	}
	if _, body := call("GET", path, "", 10); !strings.Contains(body, `"received":[1,3]`) {
		t.Errorf("got %s, want the parts 1 and 3", body)
	}
	if code, _ := call("PUT", path+"/parts/2", "b", 10); code != http.StatusNoContent {
		t.Fatalf("got %d for the part 2", code)
	}

	// The queue fails after the file was put together: calling again is enough.
	queue.err = errors.New("no queue")
	if code, _ := call("POST", path+"/complete", "", 10); code != http.StatusInternalServerError {
		t.Errorf("got %d without a queue", code)
	}
	queue.err = nil
	for range 2 {
		if code, body := call("POST", path+"/complete", "", 10); code != http.StatusNoContent {
			t.Errorf("got %d %s when finishing", code, body)
		}
	}
	if store.file != "abc" {
		t.Errorf("got the file %q", store.file)
	}
	var fileName, key, matchType string
	var teamID int64
	if err := pool.QueryRow(ctx, "SELECT file_name, s3_key, match_type, team_id FROM demo_uploads").Scan(&fileName, &key, &matchType, &teamID); err != nil {
		t.Fatal(err)
	}
	if fileName != "Match.dem" || !strings.HasSuffix(key, ".gz") || matchType != "scrim" || teamID != 1 {
		t.Errorf("recorded %s %s %s %d", fileName, key, matchType, teamID)
	}
	if queue.sent == nil || !strings.Contains(*queue.sent.MessageBody, key) {
		t.Errorf("sent %v for parsing, want %s", queue.sent, key)
	}
	if code, _ := call("PUT", path+"/parts/1", "z", 10); code != http.StatusConflict {
		t.Errorf("got %d for a part of an upload that is over", code)
	}

	// An upload nobody finished is removed, with its parts.
	if code, _ := call("POST", "/uploads", start("Other.dem", 10, "1"), 10); code != http.StatusCreated {
		t.Fatalf("got %d", code)
	}
	if err := parts.cleanOnce(ctx, time.Now().Add(-time.Hour)); err != nil || store.aborted != 0 {
		t.Errorf("removed %d recent uploads, %v", store.aborted, err)
	}
	if err := parts.cleanOnce(ctx, time.Now().Add(time.Hour)); err != nil || store.aborted != 1 {
		t.Errorf("removed %d uploads, %v, want the unfinished one", store.aborted, err)
	}
	var left int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM part_uploads").Scan(&left); err != nil || left != 0 {
		t.Errorf("%d uploads left, %v", left, err)
	}
}
