package demos

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestGrenadesHandler(t *testing.T) {
	pool := testdb.New(t)
	for _, statement := range []string{
		`INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills)
			VALUES (1, 'b', 'k', 1, 1, '[]', '[]')`,
		`INSERT INTO demo_grenades (demo_id, number, round, kind, steamid, team, damage,
				thrown_seconds, thrown_x, thrown_y, thrown_z, thrown_callout,
				landed_seconds, landed_x, landed_y, landed_z, landed_callout) VALUES
			(1, 1, 2, 'flash', 76561197960307358, 'attack', 0, 12, 1, 2, 3, 'TSpawn', 13.5, 4, 5, 6, 'Middle'),
			(1, 2, 2, 'he', 7, 'defense', 40, NULL, NULL, NULL, NULL, NULL, 8, 1, 1, 1, NULL),
			(1, 3, 1, 'molotov', 7, 'defense', 0, 5, 1, 1, 1, 'CTSpawn', NULL, NULL, NULL, NULL, NULL)`,
		"INSERT INTO demo_grenade_blinds (demo_id, number, steamid, seconds, enemy) VALUES (1, 1, 7, 2.5, true), (1, 1, 8, 3, false)",
	} {
		if _, err := pool.Exec(context.Background(), statement); err != nil {
			t.Fatal(err)
		}
	}

	get := func(id, query string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodGet, "/demos/"+id+"/grenades"+query, nil)
		request.SetPathValue("id", id)
		recorder := httptest.NewRecorder()
		NewGrenadesHandler(pool)(recorder, request)
		return recorder
	}
	list := func(query string) []Grenade {
		t.Helper()
		var grenades []Grenade
		if err := json.Unmarshal(get("1", query).Body.Bytes(), &grenades); err != nil {
			t.Fatal(err)
		}
		return grenades
	}

	all := list("")
	if len(all) != 3 || all[0].Kind != "molotov" || all[1].Kind != "he" || all[2].Kind != "flash" {
		t.Fatalf("expected grenades by round then time, got %+v", all)
	}
	if all[0].Landed != nil || all[1].Thrown != nil || all[1].Damage != 40 {
		t.Errorf("unexpected missing ends: %+v", all[:2])
	}

	secondRound := list("?round=2")
	if len(secondRound) != 2 {
		t.Fatalf("expected the grenades of round 2 only, got %+v", secondRound)
	}
	flash := secondRound[1]
	if flash.ThrowerID != "76561197960307358" || flash.Side != "t" || *flash.Thrown.Callout != "TSpawn" ||
		flash.Landed.Seconds != 13.5 || flash.Landed.Z != 6 {
		t.Errorf("unexpected flash: %+v", flash)
	}
	if len(flash.Blinds) != 2 || flash.Blinds[0] != (Blind{PlayerID: "8", Seconds: 3}) || !flash.Blinds[1].Enemy {
		t.Errorf("unexpected blinds: %+v", flash.Blinds)
	}

	if body := get("2", "").Body.String(); body != "[]\n" {
		t.Errorf("expected no grenade, got %s", body)
	}
	for _, query := range []string{"?round=first", "?round=0"} {
		if code := get("1", query).Code; code != http.StatusBadRequest {
			t.Errorf("%s: expected 400, got %d", query, code)
		}
	}
}
