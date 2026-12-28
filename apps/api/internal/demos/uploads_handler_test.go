package demos

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
	"github.com/wbach/cs-analyser/apps/api/internal/upload"
)

func TestUploadsListsTheLatestFilesFirst(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	demoID := insertDemo(t, pool, "k0")
	store := upload.Store{Pool: pool}
	for _, key := range []string{"k1", "k2", "k3"} {
		if err := store.Record(ctx, upload.Upload{Bucket: "b", Key: key, FileName: key + ".dem", PlayedAt: time.Now(), MatchType: "scrim"}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, "UPDATE demo_uploads SET status = 'duplicate', demo_id = $1 WHERE s3_key = 'k2'", demoID); err != nil {
		t.Fatal(err)
	}

	recorder := httptest.NewRecorder()
	NewUploadsHandler(pool)(recorder, asAdmin(httptest.NewRequest(http.MethodGet, "/demos/uploads", nil)))
	var uploads []Upload
	if err := json.Unmarshal(recorder.Body.Bytes(), &uploads); err != nil {
		t.Fatal(err)
	}
	if len(uploads) != 3 || uploads[0].FileName != "k3.dem" || uploads[0].Status != "queued" || uploads[0].DemoID != nil {
		t.Fatalf("unexpected uploads: %+v", uploads)
	}
	if uploads[1].Status != "duplicate" || *uploads[1].DemoID != demoID {
		t.Errorf("expected a link to the existing demo, got %+v", uploads[1])
	}
}

func TestReprocessTracksTheUpload(t *testing.T) {
	pool := testdb.New(t)
	id := insertDemo(t, pool, "k1")
	handler := NewReprocessHandler(pool, func(context.Context, string, string) error { return nil })
	read := func() (status string, message *string) {
		if err := pool.QueryRow(context.Background(), "SELECT status, error FROM demo_uploads").Scan(&status, &message); err != nil {
			t.Fatal(err)
		}
		return status, message
	}

	call(handler, id)
	if status, _ := read(); status != "queued" {
		t.Fatalf("expected a queued upload, got %s", status)
	}
	if _, err := pool.Exec(context.Background(), "UPDATE demo_uploads SET status = 'failed', error = 'bad file'"); err != nil {
		t.Fatal(err)
	}
	call(handler, id)
	if status, message := read(); status != "queued" || message != nil {
		t.Errorf("expected the failure to be cleared, got %s %v", status, message)
	}
}

func TestUpdateDetails(t *testing.T) {
	pool := testdb.New(t)
	id := insertDemo(t, pool, "k1")
	put := func(id, body string) int {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		request.SetPathValue("id", id)
		NewUpdateDetailsHandler(pool)(recorder, request)
		return recorder.Code
	}

	valid := `{"playedAt": "2026-01-11T19:00:00Z", "matchType": "scrim"}`
	if code := put(id, valid); code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", code)
	}
	var playedAt time.Time
	var matchType string
	if err := pool.QueryRow(context.Background(), "SELECT played_at, match_type FROM demos").Scan(&playedAt, &matchType); err != nil {
		t.Fatal(err)
	}
	if playedAt.UTC().Format(time.RFC3339) != "2026-01-11T19:00:00Z" || matchType != "scrim" {
		t.Errorf("unexpected details: %s %s", playedAt, matchType)
	}

	for body, want := range map[string]int{
		`{"matchType": "scrim"}`: http.StatusBadRequest,
		`{"playedAt": "2026-01-11T19:00:00Z", "matchType": "friend"}`: http.StatusBadRequest,
	} {
		if code := put(id, body); code != want {
			t.Errorf("%s: expected %d, got %d", body, want, code)
		}
	}
	if code := put("999", valid); code != http.StatusNotFound {
		t.Errorf("expected 404, got %d", code)
	}
}

func TestListCanStartFromOneDemo(t *testing.T) {
	pool := testdb.New(t)
	var ids []string
	for _, key := range []string{"k1", "k2", "k3"} {
		ids = append(ids, insertDemo(t, pool, key))
	}
	// The first demo stored is the last one played.
	if _, err := pool.Exec(context.Background(), "UPDATE demos SET played_at = now() + interval '1 day' WHERE id = $1", ids[0]); err != nil {
		t.Fatal(err)
	}

	for i, want := range []int{1, 3, 2} {
		recorder := httptest.NewRecorder()
		NewListHandler(pool)(recorder, asAdmin(httptest.NewRequest(http.MethodGet, "/demos?pageSize=1&demo="+ids[i], nil)))
		var result PaginatedDemos
		if err := json.Unmarshal(recorder.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if result.Page != want || len(result.Demos) != 1 || result.Demos[0].ID != ids[i] {
			t.Errorf("demo %s: expected page %d, got %+v", ids[i], want, result)
		}
	}
}
