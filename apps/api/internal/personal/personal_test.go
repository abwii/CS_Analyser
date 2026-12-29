package personal

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

const (
	leaver = 76561190000000001
	mate   = 76561190000000002
	rival  = 76561190000000003
)

type fakeStorage struct {
	files map[string][]byte
	err   error
}

func (f *fakeStorage) GetObject(_ context.Context, input *s3.GetObjectInput, _ ...func(*s3.Options)) (*s3.GetObjectOutput, error) {
	return &s3.GetObjectOutput{Body: io.NopCloser(bytes.NewReader(f.files[*input.Key]))}, nil
}

func (f *fakeStorage) PutObject(_ context.Context, input *s3.PutObjectInput, _ ...func(*s3.Options)) (*s3.PutObjectOutput, error) {
	content, err := io.ReadAll(input.Body)
	f.files[*input.Key] = content
	return &s3.PutObjectOutput{}, err
}

func (f *fakeStorage) DeleteObject(_ context.Context, input *s3.DeleteObjectInput, _ ...func(*s3.Options)) (*s3.DeleteObjectOutput, error) {
	if f.err != nil {
		return nil, f.err
	}
	delete(f.files, *input.Key)
	return &s3.DeleteObjectOutput{}, nil
}

func seed(t *testing.T, pool *pgxpool.Pool) *fakeStorage {
	t.Helper()
	ctx := context.Background()
	storage := &fakeStorage{files: map[string][]byte{"uploads/1": []byte("raw"), "uploads/2": []byte("raw")}}
	var replay bytes.Buffer
	lengths := []int{}
	for number := 1; number <= 2; number++ {
		start := replay.Len()
		if err := gzipTo(&replay, fmt.Appendf(nil, `{"round":%d,"players":[{"steamid":"%d"},{"steamid":"%d"}]}`, number, leaver, rival)); err != nil {
			t.Fatal(err)
		}
		lengths = append(lengths, replay.Len()-start)
	}
	storage.files["replays/1"] = replay.Bytes()
	query := strings.NewReplacer("LEAVER", fmt.Sprint(leaver), "MATE", fmt.Sprint(mate), "RIVAL", fmt.Sprint(rival)).Replace(`
		INSERT INTO teams (id, name, owner_team_id) VALUES (1, 'Home', NULL), (2, 'Alone', NULL), (3, 'Opponent', 1);
		INSERT INTO team_members (team_id, steamid, role) VALUES (1, LEAVER, 'captain'), (1, MATE, 'player'), (2, LEAVER, 'captain'), (3, LEAVER, NULL);
		INSERT INTO player_settings (steamid, profile_public) VALUES (LEAVER, true);
		INSERT INTO goals (team_id, steamid, stat, target, due_on) VALUES (1, LEAVER, 'adr', 80, '2026-05-01');
		INSERT INTO practices (id, team_id, scheduled_at) VALUES (1, 1, now());
		INSERT INTO practice_presence (practice_id, steamid, answer) VALUES (1, LEAVER, 'yes'), (1, MATE, 'yes');
		INSERT INTO upload_tokens (steamid, name, token_hash, team_id, match_type) VALUES (LEAVER, 'PC', 'x', 1, 'scrim');
		INSERT INTO strats (team_id, map_name, side, type, name, roles) VALUES (1, 'de_nuke', 't', 'rush', 'Rush', '[{"name":"Entry","playerId":"LEAVER"},{"name":"AWP","playerId":"MATE"}]');
		INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, replay_key) VALUES
			(1, 'b', 'uploads/1', 13, 1, '[{"name":"Rival","steamid":RIVAL,"team_number":3},{"name":"Leaver","steamid":LEAVER,"team_number":2}]',
				'[{"round":1,"attacker_name":"Leaver","attacker_steamid":LEAVER,"victim_name":"Rival","victim_steamid":RIVAL},
				{"round":2,"attacker_name":null,"attacker_steamid":null,"victim_name":"Leaver","victim_steamid":LEAVER}]', 'replays/1'),
			(2, 'b', 'uploads/2', 13, 1, '[{"name":"Rival","steamid":RIVAL,"team_number":3}]', '[]', NULL);
		INSERT INTO demo_rounds (demo_id, round, duration_seconds, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy) VALUES
			(1, 1, 60, 0, 0, 'eco', 0, 0, 'eco'), (1, 2, 60, 0, 0, 'eco', 0, 0, 'eco');
		INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr) VALUES (1, LEAVER, 1, 0.5, 70, 1, 90), (1, RIVAL, 0.5, 1, 60, 1, 50);
		INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z) VALUES (1, LEAVER, 1, 10, 't', 1, 2, 3);
		INSERT INTO demo_grenades (demo_id, number, round, kind, steamid, team, damage) VALUES (1, 1, 1, 'flash', LEAVER, 'attack', 0);
		INSERT INTO demo_grenade_blinds (demo_id, number, steamid, seconds, enemy) VALUES (1, 1, LEAVER, 2, false);
		INSERT INTO demo_kills (demo_id, number, round, seconds, weapon, headshot, flash_assist, attacker_steamid, victim_steamid, assister_steamid, attacker_team, victim_team) VALUES
			(1, 1, 1, 10, 'ak47', true, false, LEAVER, RIVAL, NULL, 'attack', 'defense'), (1, 2, 2, 10, 'ak47', true, false, RIVAL, LEAVER, NULL, 'defense', 'attack'), (1, 3, 2, 12, 'ak47', true, false, MATE, RIVAL, LEAVER, 'attack', 'defense');
		INSERT INTO review_notes (team_id, demo_id, round, seconds, author_steamid, player_steamid, text) VALUES
			(1, 1, 1, 5, LEAVER, MATE, 'Written by the leaver'), (1, 1, 1, 6, MATE, LEAVER, 'About the leaver');`)
	if _, err := pool.Exec(ctx, query); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE demo_rounds SET replay_offset = CASE round WHEN 1 THEN 0 ELSE $1::int END, replay_length = CASE round WHEN 1 THEN $1::int ELSE $2::int END`, lengths[0], lengths[1]); err != nil {
		t.Fatal(err)
	}
	return storage
}

func newHandler(pool *pgxpool.Pool, storage *fakeStorage) Handler {
	nothing := func(context.Context, int64) error { return nil }
	return Handler{Pool: pool, Storage: storage, ForgetUploads: nothing, ForgetCaches: nothing}
}

func call(handler http.HandlerFunc, steamID int64) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/", nil)
	handler(recorder, request.WithContext(access.WithViewer(context.Background(), access.Viewer{SteamID: steamID})))
	return recorder
}

// mentions lists the tables that hold a text anywhere.
func mentions(t *testing.T, pool *pgxpool.Pool, text string) []string {
	t.Helper()
	ctx := context.Background()
	rows, err := pool.Query(ctx, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")
	if err != nil {
		t.Fatal(err)
	}
	tables, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	var found []string
	for _, table := range tables {
		var present bool
		if err := pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM "+pgx.Identifier{table}.Sanitize()+" t WHERE t::text LIKE '%' || $1 || '%')", text).Scan(&present); err != nil {
			t.Fatal(err)
		}
		if present {
			found = append(found, table)
		}
	}
	return found
}

func TestErase(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	storage := seed(t, pool)
	handler := newHandler(pool, storage)
	id := fmt.Sprint(leaver)
	if found := mentions(t, pool, id); len(found) < 12 {
		t.Fatalf("the test data only has the player in %v", found)
	}

	if code := call(handler.Erase, 0).Code; code != http.StatusForbidden {
		t.Errorf("got %d without a Steam account", code)
	}
	storage.err = errors.New("down")
	if code := call(handler.Erase, leaver).Code; code != http.StatusInternalServerError {
		t.Errorf("got %d while the storage is down", code)
	}
	storage.err = nil
	// The second time finds nothing left to do.
	for range 2 {
		if recorder := call(handler.Erase, leaver); recorder.Code != http.StatusNoContent {
			t.Fatalf("got %d %s", recorder.Code, recorder.Body)
		}
	}
	for _, text := range []string{id, "Leaver", "Written by the leaver"} {
		if found := mentions(t, pool, text); len(found) != 0 {
			t.Errorf("%q is still in %v", text, found)
		}
	}

	// The stats of the match, the team and the notes of others stay.
	var alias int64
	var same bool
	if err := pool.QueryRow(ctx, `SELECT e.alias,
			(SELECT adr FROM player_stats WHERE steamid = e.alias) = 90
			AND (SELECT count(*) FROM player_stats WHERE demo_id = 1) = 2
			AND (SELECT kills #>> '{0,victim_name}' FROM demos WHERE id = 1) = 'Rival'
			AND (SELECT kills #>> '{0,attacker_steamid}' FROM demos WHERE id = 1) = e.alias::text
			AND (SELECT players #>> '{0,name}' FROM demos WHERE id = 1) = 'Rival'
			AND (SELECT player_steamid FROM review_notes) = e.alias
			AND (SELECT role FROM team_members WHERE team_id = 1 AND steamid <> e.alias) = 'captain'
			AND (SELECT string_agg(name, ',' ORDER BY id) FROM teams) = 'Home,Opponent'
			AND (SELECT roles #>> '{0,playerId}' FROM strats) = ''
			AND (SELECT count(*) FROM demos WHERE file_deleted_at IS NOT NULL) = 1
		FROM erased_players e`).Scan(&alias, &same); err != nil {
		t.Fatal(err)
	}
	if !same {
		t.Error("the erasure changed more than the player")
	}
	if storage.files["uploads/1"] != nil || storage.files["replays/1"] != nil || storage.files["uploads/2"] == nil || len(storage.files) != 2 {
		t.Errorf("%d files left, want the other demo and the new replay", len(storage.files))
	}
	rows, err := pool.Query(ctx, "SELECT d.replay_key, r.replay_offset, r.replay_length FROM demo_rounds r JOIN demos d ON d.id = r.demo_id ORDER BY r.round")
	if err != nil {
		t.Fatal(err)
	}
	for number := 1; rows.Next(); number++ {
		var key string
		var offset, length int
		if err := rows.Scan(&key, &offset, &length); err != nil {
			t.Fatal(err)
		}
		plain, err := gunzip(storage.files[key][offset : offset+length])
		want := fmt.Sprintf(`{"round":%d,"players":[{"steamid":"%d"},{"steamid":"%d"}]}`, number, alias, rival)
		if err != nil || string(plain) != want {
			t.Errorf("round %d reads %s, %v", number, plain, err)
		}
	}

	// The worker stores a demo sent later: the player is replaced at once.
	add := func(demoID int) {
		if _, err := pool.Exec(ctx, `INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills) VALUES
			($1::bigint, 'b', $1::bigint::text, 13, 1, jsonb_build_array(jsonb_build_object('name', 'Leaver', 'steamid', $2::bigint, 'team_number', 2)), '[]')`, demoID, leaver); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, "SELECT apply_erasures($1)", demoID); err != nil {
			t.Fatal(err)
		}
	}
	add(10)
	if found := mentions(t, pool, id); len(found) != 0 {
		t.Errorf("a new demo brings the player back in %v", found)
	}
	if code := call(handler.Restore, leaver).Code; code != http.StatusNoContent {
		t.Errorf("got %d", code)
	}
	add(11)
	if found := mentions(t, pool, id); len(found) != 1 {
		t.Errorf("got the player in %v, want them back in new demos", found)
	}
}

func TestExport(t *testing.T) {
	pool := testdb.New(t)
	handler := newHandler(pool, seed(t, pool))
	recorder := call(handler.Export, leaver)
	var export map[string][]map[string]any
	if err := json.Unmarshal(recorder.Body.Bytes(), &export); err != nil {
		t.Fatalf("%v: %s", err, recorder.Body)
	}
	for section, want := range map[string]int{
		"account": 1, "teams": 2, "goals": 1, "practices": 1, "computersSendingDemos": 1, "unfinishedUploads": 0, "notesWritten": 1, "notesAboutYou": 1,
		"matches": 1, "rounds": 0, "kills": 1, "assists": 1, "deaths": 1, "grenades": 1, "blinded": 1, "positions": 1,
	} {
		if got, present := export[section]; !present || len(got) != want {
			t.Errorf("%s has %d rows, want %d", section, len(got), want)
		}
	}
	if export["account"][0]["steam_id"] != fmt.Sprint(leaver) || export["matches"][0]["nickname"] != "Leaver" {
		t.Errorf("got %v and %v", export["account"], export["matches"])
	}
	for _, other := range []string{fmt.Sprint(mate), fmt.Sprint(rival), "Rival"} {
		if strings.Contains(recorder.Body.String(), other) {
			t.Errorf("the export holds %s, who is someone else", other)
		}
	}
}
