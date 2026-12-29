package grenades

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func smoke(day int, steamID int64, fromX, landedX float64) Thrown {
	return Thrown{
		Lineup: Lineup{
			Kind: "smoke", Throw: matchdata.Throw{Style: "jump", Strength: "full", Steady: true},
			From: Point{X: fromX}, Landed: Point{X: landedX}, LandedCallout: "Middle",
		},
		DemoID: int64(day), Number: 1, Round: day, PlayedAt: time.Date(2026, 1, day, 0, 0, 0, 0, time.UTC), Side: "t", SteamID: steamID, Seconds: float64(day),
	}
}

func TestGroupGathersTheSameGrenade(t *testing.T) {
	moving := smoke(9, 3, 10, 1010)
	moving.Steady = false
	light := smoke(4, 1, 0, 1000)
	light.Strength = "light"
	flash := smoke(5, 1, 0, 1000)
	flash.Kind = "flash"
	targets := Group([]Thrown{
		smoke(1, 1, 0, 1000), smoke(2, 1, 20, 1040), smoke(3, 2, 5, 950), moving, // the same one
		light,                 // another button
		smoke(6, 1, 600, 900), // from elsewhere, to the same place
		smoke(7, 1, 0, 3000),  // to elsewhere
		flash,
	})

	if len(targets) != 3 || targets[0].Count != 6 || len(targets[0].Lineups) != 3 || targets[0].Callout != "Middle" {
		t.Fatalf("unexpected targets: %+v", targets)
	}
	first := targets[0].Lineups[0]
	if first.Count != 4 || len(first.Players) != 3 || first.Players[0] != (Player{"1", 2}) {
		t.Errorf("unexpected lineup: %+v", first)
	}
	// The latest throw was done on the move: the lineup is read from the one before.
	if first.DemoID != "3" || first.From.X != 5 || first.Seconds != 3 {
		t.Errorf("read from the wrong throw: %+v", first)
	}
	if len(first.Examples) != 4 || first.Examples[0].DemoID != "9" {
		t.Errorf("examples must start with the latest: %+v", first.Examples)
	}
}

func TestLibraryAndBook(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `
		INSERT INTO teams (id, name) VALUES (1, 'Us');
		INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name) VALUES
			(1, 'b', '1', 13, 5, '[{"steamid": 10, "name": "Ann", "team_number": 2}, {"steamid": 20, "name": "Bob", "team_number": 3}]', '[]', 'de_nuke'),
			(2, 'b', '2', 13, 5, '[{"steamid": 20, "name": "Bobby", "team_number": 2}]', '[]', 'de_nuke');
		INSERT INTO demo_teams (demo_id, team_number, team_id) VALUES (1, 2, 1);
		INSERT INTO demo_rounds (demo_id, round, duration_seconds, t_team_number, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy) VALUES
			(1, 1, 60, 2, 0, 0, 'full', 0, 0, 'full'), (1, 13, 60, 3, 0, 0, 'full', 0, 0, 'full'), (2, 1, 60, 2, 0, 0, 'full', 0, 0, 'full');
		INSERT INTO demo_grenades (demo_id, number, round, kind, steamid, team, damage, thrown_seconds, thrown_x, thrown_y, thrown_z, thrown_callout,
			landed_seconds, landed_x, landed_y, landed_z, landed_callout, throw_style, throw_strength, crouched, from_x, from_y, from_z, steady, pitch, yaw) VALUES
			(1, 1, 1, 'smoke', 10, 'attack', 0, 9, 0, 0, 0, 'TSpawn', 12, 500, 0, 0, 'Outside', 'jump', 'full', false, 1, 2, 3, true, -20, 90),
			(1, 2, 1, 'smoke', 20, 'defense', 0, 9, 0, 0, 0, 'Ramp', 12, 900, 0, 0, 'Ramp', 'stand', 'full', false, 1, 2, 3, true, -20, 90),
			(1, 3, 13, 'smoke', 10, 'defense', 0, 9, 0, 0, 0, 'Ramp', 12, 900, 0, 0, 'Ramp', 'stand', NULL, false, 1, 2, 3, true, -20, 90),
			(2, 1, 1, 'smoke', 20, 'attack', 0, 9, 0, 0, 0, 'TSpawn', 12, 500, 0, 0, 'Outside', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);`,
	); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("GET /teams/{id}/grenades", NewLibraryHandler(pool, ""))
	mux.Handle("GET /teams/{id}/grenade-book", NewBookHandler(pool))
	mux.Handle("POST /teams/{id}/grenade-book", NewSaveHandler(pool))
	mux.Handle("DELETE /teams/{id}/grenade-book/{grenadeId}", NewDeleteHandler(pool))
	call := func(method, path, body string, into any) int {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		mux.ServeHTTP(w, r.WithContext(access.WithViewer(ctx, access.Viewer{Admin: true})))
		if into != nil {
			if err := json.Unmarshal(w.Body.Bytes(), into); err != nil {
				t.Fatalf("%s %s: %v in %s", method, path, err, w.Body)
			}
		}
		return w.Code
	}

	var ours, all Library
	call("GET", "/teams/1/grenades?map=de_nuke", "", &ours)
	if ours.Matches != 1 || ours.Outdated != 0 || len(ours.Targets) != 2 {
		t.Errorf("the team threw one grenade on each side: %+v", ours)
	}
	call("GET", "/teams/1/grenades?map=de_nuke&by=all", "", &all)
	if all.Matches != 2 || all.Outdated != 1 || len(all.Targets) != 2 || len(all.Targets[0].Lineups) != 2 || all.Names["10"] != "Ann" {
		t.Errorf("unexpected library of everyone: %+v", all)
	}
	if code := call("GET", "/teams/1/grenades", "", nil); code != http.StatusBadRequest {
		t.Errorf("a map is required, got %d", code)
	}

	for body, want := range map[string]int{
		`{"demoId": "1", "number": 1, "name": " Outside ", "note": "with the execute"}`: http.StatusCreated,
		`{"demoId": "1", "number": 1, "name": " "}`:                                     http.StatusBadRequest,
		`{"demoId": "2", "number": 1, "name": "No throw recorded"}`:                     http.StatusNotFound,
	} {
		if code := call("POST", "/teams/1/grenade-book", body, nil); code != want {
			t.Errorf("%s: expected %d, got %d", body, want, code)
		}
	}
	var book []Saved
	call("GET", "/teams/1/grenade-book", "", &book)
	if len(book) != 1 || book[0].Name != "Outside" || book[0].Side != "t" || book[0].Style != "jump" || book[0].From != (Point{1, 2, 3}) || book[0].FromCallout != "TSpawn" {
		t.Fatalf("unexpected book: %+v", book)
	}
	if code := call("DELETE", "/teams/2/grenade-book/"+book[0].ID, "", nil); code != http.StatusNotFound {
		t.Errorf("another team must not delete it, got %d", code)
	}
	if code := call("DELETE", "/teams/1/grenade-book/"+book[0].ID, "", nil); code != http.StatusNoContent {
		t.Errorf("expected the grenade to be deleted, got %d", code)
	}
}
