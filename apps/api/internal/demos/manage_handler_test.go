package demos

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/aws/aws-sdk-go-v2/service/s3"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

type fakeStorage struct {
	deleted []string
	err     error
}

func (f *fakeStorage) DeleteObject(_ context.Context, input *s3.DeleteObjectInput, _ ...func(*s3.Options)) (*s3.DeleteObjectOutput, error) {
	f.deleted = append(f.deleted, *input.Bucket+"/"+*input.Key)
	return &s3.DeleteObjectOutput{}, f.err
}

func call(handler http.HandlerFunc, id string) int {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/", nil)
	request.SetPathValue("id", id)
	handler(recorder, request)
	return recorder.Code
}

func TestReprocessEnqueuesTheStoredFile(t *testing.T) {
	pool := testdb.New(t)
	id := insertDemo(t, pool, "k1")
	var sent []string
	var enqueueErr error
	handler := NewReprocessHandler(pool, func(_ context.Context, bucket, key string) error {
		sent = append(sent, bucket+"/"+key)
		return enqueueErr
	})

	if code := call(handler, id); code != http.StatusAccepted || len(sent) != 1 || sent[0] != "b/k1" {
		t.Fatalf("expected b/k1 to be enqueued, got %d %v", code, sent)
	}
	if code := call(handler, "999"); code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", code)
	}
	if code := call(handler, "abc"); code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", code)
	}
	enqueueErr = errors.New("queue down")
	if code := call(handler, id); code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", code)
	}
	if _, err := pool.Exec(context.Background(), "UPDATE demos SET file_deleted_at = now()"); err != nil {
		t.Fatal(err)
	}
	if code := call(handler, id); code != http.StatusConflict || len(sent) != 2 {
		t.Fatalf("expected 409 without the file, got %d and %v", code, sent)
	}
}

func TestDeleteRemovesTheDemoAndItsFiles(t *testing.T) {
	pool := testdb.New(t)
	id := insertDemo(t, pool, "k1")
	kept := insertDemo(t, pool, "k2")
	if _, err := pool.Exec(context.Background(), "UPDATE demos SET replay_key = 'replays/r1' WHERE id = $1", id); err != nil {
		t.Fatal(err)
	}
	storage := &fakeStorage{err: errors.New("storage down")}
	handler := NewDeleteHandler(pool, storage)

	if code := call(handler, id); code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", code)
	}
	if !slices.Equal(storage.deleted, []string{"b/k1", "b/replays/r1"}) {
		t.Fatalf("expected the demo and its replay to be deleted, got %v", storage.deleted)
	}
	var left string
	if err := pool.QueryRow(context.Background(), "SELECT string_agg(id::text, ',') FROM demos").Scan(&left); err != nil || left != kept {
		t.Fatalf("expected only demo %s to be left, got %q (%v)", kept, left, err)
	}
	if code := call(handler, id); code != http.StatusNotFound {
		t.Fatalf("expected 404 on a second delete, got %d", code)
	}
}
