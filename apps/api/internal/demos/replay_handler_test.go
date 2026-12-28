package demos

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/service/s3"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

type fakeReader struct{ asked string }

func (f *fakeReader) GetObject(_ context.Context, input *s3.GetObjectInput, _ ...func(*s3.Options)) (*s3.GetObjectOutput, error) {
	f.asked = *input.Bucket + "/" + *input.Key + " " + *input.Range
	return &s3.GetObjectOutput{Body: io.NopCloser(strings.NewReader("round"))}, nil
}

func TestReplayHandlers(t *testing.T) {
	pool := testdb.New(t)
	id := insertDemo(t, pool, "k1")
	if _, err := pool.Exec(context.Background(), `
		WITH located AS (UPDATE demos SET replay_key = 'replays/r1' WHERE id = $1 RETURNING id),
		positions AS (
			INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z)
			SELECT id, 1, 1, tick, 'attack', 100 + tick, 200, 0 FROM located, generate_series(1, 5) tick
		)
		INSERT INTO demo_rounds (demo_id, round, duration_seconds, t_equipment, t_money, t_buy, ct_equipment, ct_money,
			ct_buy, replay_offset, replay_length)
		SELECT id, number, 60, 0, 0, 'eco', 0, 0, 'eco', offsets, lengths
		FROM located, (VALUES (1, 0, 5), (2, 5, 5), (3, NULL, NULL)) AS r (number, offsets, lengths)`, id); err != nil {
		t.Fatal(err)
	}

	get := func(handler http.HandlerFunc, round string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		request.SetPathValue("id", id)
		request.SetPathValue("round", round)
		recorder := httptest.NewRecorder()
		handler(recorder, request)
		return recorder
	}

	var replay Replay
	if err := json.Unmarshal(get(NewReplayHandler(pool, "http://api"), "").Body.Bytes(), &replay); err != nil {
		t.Fatal(err)
	}
	if !replay.Available || len(replay.Rounds) != 3 || len(replay.Players) != 10 || replay.Players[0].SteamID != "1" {
		t.Errorf("unexpected replay: %+v", replay)
	}
	// No radar image: the ground shows where players walked.
	if replay.Map.Bounds == nil || len(replay.Ground) != 1 || replay.Ground[0] != [3]int{128, 192, 0} {
		t.Errorf("unexpected map: %+v, ground %v", replay.Map, replay.Ground)
	}

	reader := &fakeReader{}
	handler := NewRoundReplayHandler(pool, reader)
	response := get(handler, "2")
	if response.Body.String() != "round" || response.Header().Get("Content-Encoding") != "gzip" || reader.asked != "b/replays/r1 bytes=5-9" {
		t.Errorf("unexpected round: %s, asked %s", response.Body, reader.asked)
	}
	for round, expected := range map[string]int{"3": http.StatusNotFound, "9": http.StatusNotFound, "x": http.StatusBadRequest} {
		if code := get(handler, round).Code; code != expected {
			t.Errorf("round %s: expected %d, got %d", round, expected, code)
		}
	}
}
