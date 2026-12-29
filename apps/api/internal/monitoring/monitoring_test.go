package monitoring

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestAlerts(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	start := time.Now()
	var messages []string
	var refused error
	watcher := Watcher{Pool: pool, Tell: func(_ context.Context, text string) error {
		if refused == nil {
			messages = append(messages, text)
		}
		return refused
	}}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	// step looks once after some minutes, and checks what was sent.
	step := func(name string, minutes float64, want ...string) {
		t.Helper()
		messages = nil
		err := watcher.look(ctx, start.Add(time.Duration(minutes*float64(time.Minute))))
		if (err != nil) != (refused != nil) {
			t.Fatalf("%s: %v", name, err)
		}
		if len(messages) != len(want) {
			t.Fatalf("%s: got %q, want %d messages", name, messages, len(want))
		}
		for i, part := range want {
			if !strings.Contains(messages[i], part) {
				t.Errorf("%s: got %q, want %q", name, messages[i], part)
			}
		}
	}
	beat := func(minutes float64) {
		exec(`INSERT INTO worker_heartbeat (seen_at) VALUES ($1) ON CONFLICT (only_one) DO UPDATE SET seen_at = $1`, start.Add(time.Duration(minutes*float64(time.Minute))))
	}

	step("nothing has ever run", 60)
	beat(0)
	step("the worker is there", 1)
	step("it has just missed a beat", 4)
	step("it stopped", 6, "worker has stopped")
	step("still stopped, told once", 7)
	beat(8)
	refused = errors.New("down")
	step("the message cannot leave", 8)
	refused = nil
	step("it leaves the next time", 9, "runs again")

	exec("INSERT INTO demo_uploads (s3_bucket, s3_key, file_name) VALUES ('b', 'one', 'one.dem')")
	beat(14)
	step("a demo has just been sent", 9)
	step("the worker does nothing with it", 14, "no demo has been processed")
	exec("UPDATE demo_uploads SET status = 'processing'")
	exec("UPDATE demo_uploads SET status = 'processed'")
	step("it ends", 14, "processed again")

	for range manyFailures {
		exec("INSERT INTO demo_uploads (s3_bucket, s3_key, file_name, status, error) VALUES ('b', gen_random_uuid()::text, 'bad.dem', 'failed', 'cut short')")
	}
	step("many demos fail", 14, "5 demos failed")
	beat(80)
	step("an hour later", 80, "no longer fail")
}

func TestUploadTimes(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, "INSERT INTO demo_uploads (s3_bucket, s3_key, file_name) VALUES ('b', 'k', 'one.dem')"); err != nil {
		t.Fatal(err)
	}
	// Each change is a transaction of its own, so the times differ.
	state := func(change string) (queued time.Time, started, finished *time.Time) {
		t.Helper()
		if _, err := pool.Exec(ctx, "UPDATE demo_uploads SET "+change); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, "SELECT queued_at, started_at, finished_at FROM demo_uploads").Scan(&queued, &started, &finished); err != nil {
			t.Fatal(err)
		}
		return queued, started, finished
	}
	first, started, _ := state("status = 'processing'")
	if started == nil {
		t.Fatal("the start is not known")
	}
	if again, _, _ := state("status = 'queued', error = 'storage down'"); !again.Equal(first) {
		t.Error("another attempt starts the wait again")
	}
	queue, err := loadQueue(ctx, pool, time.Now())
	if err != nil || queue.Waiting != 1 || queue.HourFailed != 1 || queue.WorkerRunning {
		t.Errorf("got %+v, %v", queue, err)
	}
	state("status = 'processing', error = NULL")
	_, _, finished := state("status = 'processed'")
	if finished == nil {
		t.Fatal("the end is not known")
	}
	if _, _, later := state("status = 'processed'"); !later.Equal(*finished) {
		t.Error("the end moved")
	}
	if again, _, end := state("status = 'queued'"); !again.After(first) || end != nil {
		t.Error("a demo processed again does not start a new wait")
	}
}

func TestReport(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), `
		INSERT INTO demo_uploads (s3_bucket, s3_key, file_name) VALUES ('b', '1', 'good.dem'), ('b', '2', 'bad.dem');
		UPDATE demo_uploads SET status = 'processing';
		UPDATE demo_uploads SET status = 'processed' WHERE s3_key = '1';
		UPDATE demo_uploads SET status = 'failed', error = 'cut short' WHERE s3_key = '2'`); err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	NewHandler(pool, NewRequests(), true)(recorder, httptest.NewRequest(http.MethodGet, "/admin/monitoring", nil))
	var report Report
	if err := json.Unmarshal(recorder.Body.Bytes(), &report); err != nil {
		t.Fatalf("%v: %s", err, recorder.Body)
	}
	if report.Processing.Finished != 2 || report.Processing.Failed != 1 || report.Processing.MedianSeconds == nil || !report.Told {
		t.Errorf("got %+v", report)
	}
	if len(report.Failures) != 1 || report.Failures[0].FileName != "bad.dem" || report.Failures[0].Reason != "cut short" || report.Failures[0].Retrying {
		t.Errorf("got %+v", report.Failures)
	}
}

func TestRequests(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	requests := NewRequests()
	requests.now = func() time.Time { return now }
	mux := http.NewServeMux()
	took := map[string]time.Duration{"1": 5 * time.Millisecond, "2": 700 * time.Millisecond}
	mux.HandleFunc("GET /teams/{id}", func(w http.ResponseWriter, r *http.Request) { now = now.Add(took[r.PathValue("id")]) })
	mux.HandleFunc("GET /broken", func(w http.ResponseWriter, r *http.Request) { http.Error(w, "no", http.StatusInternalServerError) })
	mux.HandleFunc("GET /stream", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := w.(*statusWriter); ok {
			t.Error("a request that stays open is measured")
		}
	})
	handler := requests.Middleware(map[string]bool{"/stream": true}, mux)
	for _, path := range append(slices.Repeat([]string{"/teams/1"}, 18), "/teams/2", "/teams/2", "/broken", "/nothing/1", "/nothing/2", "/stream") {
		handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, path, nil))
	}
	report := requests.report()
	if report.Requests != 23 || report.Errors != 1 || len(report.Slowest) != 3 {
		t.Fatalf("got %+v", report)
	}
	if slowest := report.Slowest[0]; slowest.Route != "GET /teams/{id}" || slowest.Requests != 20 || slowest.Within != 1000 {
		t.Errorf("got %+v", slowest)
	}
	now = now.Add(time.Hour)
	if report := requests.report(); report.Requests != 0 || report.Within != 0 {
		t.Errorf("an hour later: %+v", report)
	}
}
