package demos

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestReportHandler(t *testing.T) {
	pool := testdb.New(t)
	_, err := pool.Exec(context.Background(), `
		INSERT INTO demos (id, s3_bucket, s3_key, map_name, team_t_score, team_ct_score, players, kills) VALUES
			(1, 'b', 'k', 'de_nuke', 1, 1, '[{"steamid":11,"name":"a","team_number":2},{"steamid":12,"name":"b","team_number":2},{"steamid":21,"name":"c","team_number":3}]', '[]');
		INSERT INTO demo_rounds (demo_id, round, duration_seconds, winner, t_team_number, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy) VALUES
			(1, 1, 90, 'attack', 3, 4000, 0, 'pistol', 4000, 0, 'pistol'),
			(1, 2, 90, 'attack', 2, 4000, 0, 'eco', 4000, 0, 'eco');
		INSERT INTO demo_kills (demo_id, number, round, seconds, headshot, attacker_steamid, attacker_team, victim_steamid, victim_team, assister_steamid, flash_assist) VALUES
			(1, 1, 1, 10, false, 12, 'defense', 11, 'defense', NULL, false),
			(1, 2, 1, 20, false, 21, 'attack', 12, 'defense', NULL, false),
			(1, 3, 2, 30, false, 12, 'attack', 21, 'defense', 11, false),
			(1, 4, 2, 95, false, NULL, NULL, 11, 'attack', 12, false);
		INSERT INTO demo_player_rounds (demo_id, round, steamid, team, equipment, money) VALUES
			(1, 2, 11, 'attack', 0, 0), (1, 2, 12, 'attack', 0, 0);
		INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr) VALUES (1, 12, 1, 0.5, 100, 1, 80);`)
	if err != nil {
		t.Fatal(err)
	}
	get := func(id string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodGet, "/demos/"+id+"/report", nil)
		request.SetPathValue("id", id)
		recorder := httptest.NewRecorder()
		NewReportHandler(pool)(recorder, request)
		return recorder
	}

	var report Report
	if err := json.Unmarshal(get("1").Body.Bytes(), &report); err != nil {
		t.Fatal(err)
	}
	if report.MapName != "de_nuke" || len(report.Rounds) != 2 || len(report.Sides) != 2 || report.Sides[0].Number != 2 {
		t.Fatalf("unexpected report: %+v", report)
	}
	first := report.Sides[0].Players
	if len(first) != 2 || first[0].Name != "b" {
		t.Fatalf("expected the best player first, got %+v", first)
	}
	// The kill of a teammate counts for nobody, and is no opening duel. Nor does
	// the damage done to a teammate make an assist.
	if first[0].Assists != 0 || first[0].Kills != 1 || first[0].Deaths != 1 || first[0].OpeningKills != 1 || first[0].OpeningDeaths != 1 {
		t.Errorf("unexpected line: %+v", first[0])
	}
	want := 0.73 + 0.3591*0.5 - 0.5329*0.5 + 0.2372*(2.13*0.5-0.41) + 0.0032*80 + 0.1587
	if first[0].Rating == nil || math.Abs(*first[0].Rating-want) > 1e-9 {
		t.Errorf("unexpected rating: %v, want %v", first[0].Rating, want)
	}
	if first[1].Deaths != 2 || first[1].Assists != 1 || first[1].OpeningDeaths != 0 || first[1].Rating != nil {
		t.Errorf("unexpected line: %+v", first[1])
	}

	if code := get("2").Code; code != http.StatusNotFound {
		t.Errorf("expected 404, got %d", code)
	}
	if code := get("last").Code; code != http.StatusBadRequest {
		t.Errorf("expected 400, got %d", code)
	}
}
