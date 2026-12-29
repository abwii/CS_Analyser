package retention

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

type fakeStorage struct {
	deleted []string
	err     error
}

func (f *fakeStorage) DeleteObject(_ context.Context, input *s3.DeleteObjectInput, _ ...func(*s3.Options)) (*s3.DeleteObjectOutput, error) {
	if f.err != nil {
		return nil, f.err
	}
	f.deleted = append(f.deleted, *input.Key)
	return &s3.DeleteObjectOutput{}, nil
}

// ListObjectsV2 gives its files in two pages.
func (f *fakeStorage) ListObjectsV2(_ context.Context, input *s3.ListObjectsV2Input, _ ...func(*s3.Options)) (*s3.ListObjectsV2Output, error) {
	if input.ContinuationToken == nil {
		return &s3.ListObjectsV2Output{
			IsTruncated: aws.Bool(true), NextContinuationToken: aws.String("next"),
			Contents: []types.Object{{Key: aws.String("uploads/a.gz"), Size: aws.Int64(300)}, {Key: aws.String("maps/a.png"), Size: aws.Int64(5)}},
		}, nil
	}
	return &s3.ListObjectsV2Output{
		Contents: []types.Object{{Key: aws.String("uploads/b.dem"), Size: aws.Int64(200)}, {Key: aws.String("replays/a"), Size: aws.Int64(10)}},
	}, nil
}

func TestFiles(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, replay_key, file_added_at) VALUES
			(1, 'b', 'uploads/old', 13, 1, '[]', '[]', 'replays/1', now() - interval '31 days'),
			(2, 'b', 'uploads/recent', 13, 1, '[]', '[]', 'replays/2', now() - interval '29 days'),
			(3, 'b', 'uploads/waiting', 13, 1, '[]', '[]', 'replays/3', now() - interval '40 days');
		INSERT INTO demo_uploads (s3_bucket, s3_key, file_name, status, demo_id) VALUES
			('b', 'uploads/old', 'old', 'processed', 1), ('b', 'uploads/waiting', 'waiting', 'queued', 3)`); err != nil {
		t.Fatal(err)
	}
	storage := &fakeStorage{err: errors.New("down")}
	files := Files{Pool: pool, Storage: storage, Bucket: "b", Days: 30}
	before := time.Now().AddDate(0, 0, -30)
	if removed, err := files.removeBefore(ctx, before); err == nil || removed != 0 {
		t.Errorf("got %d, %v while the storage is down", removed, err)
	}
	storage.err = nil
	for _, want := range []int{1, 0} {
		if removed, err := files.removeBefore(ctx, before); err != nil || removed != want {
			t.Errorf("removed %d, %v, want %d", removed, err, want)
		}
	}
	if !slices.Equal(storage.deleted, []string{"uploads/old"}) {
		t.Errorf("deleted %v, want the old file only", storage.deleted)
	}

	recorder := httptest.NewRecorder()
	files.Usage(recorder, httptest.NewRequest(http.MethodGet, "/admin/storage", nil))
	var usage Usage
	if err := json.Unmarshal(recorder.Body.Bytes(), &usage); err != nil {
		t.Fatal(err)
	}
	want := Usage{Demos: Room{Files: 2, Bytes: 500}, Replays: Room{Files: 1, Bytes: 10}, Images: Room{Files: 1, Bytes: 5}, Removed: 1, Days: 30}
	if usage != want {
		t.Errorf("got %+v, want %+v", usage, want)
	}
}
