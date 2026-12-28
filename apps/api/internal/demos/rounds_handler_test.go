package demos

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func TestRoundsHandler(t *testing.T) {
	pool := testdb.New(t)
	_, err := pool.Exec(context.Background(), `
		WITH demo AS (
			INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills)
			VALUES (1, 'b', 'k', 1, 1, '[]', '[]') RETURNING id
		)
		INSERT INTO demo_rounds (demo_id, round, duration_seconds, winner, end_reason, t_team_number, bomb_site,
			bomb_planted_seconds, bomb_defused_seconds, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
		SELECT id, 2, 60, 'defense', 'bomb_defused', 3, 'A', 40, 60, 12000, 500, 'force', 26000, 9000, 'full' FROM demo
		UNION ALL
		SELECT id, 1, 90, 'attack', 'ct_killed', 3, NULL, NULL, NULL, 4200, 600, 'pistol', 4250, 750, 'pistol' FROM demo`)
	if err != nil {
		t.Fatal(err)
	}

	get := func(id string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodGet, "/demos/"+id+"/rounds", nil)
		request.SetPathValue("id", id)
		recorder := httptest.NewRecorder()
		NewRoundsHandler(pool)(recorder, request)
		return recorder
	}

	var rounds []Round
	if err := json.Unmarshal(get("1").Body.Bytes(), &rounds); err != nil {
		t.Fatal(err)
	}
	if len(rounds) != 2 || rounds[0].Round != 1 || rounds[1].Round != 2 {
		t.Fatalf("expected both rounds in order, got %+v", rounds)
	}
	if rounds[0].Bomb != nil || *rounds[0].Winner != "t" || rounds[0].T.Buy != "pistol" {
		t.Errorf("unexpected first round: %+v", rounds[0])
	}
	second := rounds[1]
	if second.Bomb == nil || *second.Bomb.Site != "A" || second.Bomb.PlantedSeconds != 40 || *second.Bomb.DefusedSeconds != 60 {
		t.Errorf("unexpected bomb: %+v", second.Bomb)
	}
	if *second.Winner != "ct" || *second.TTeamNumber != 3 || second.T.Buy != "force" || second.CT != (TeamBuy{Buy: "full", Equipment: 26000, Money: 9000}) {
		t.Errorf("unexpected second round: %+v", second)
	}

	if body := get("2").Body.String(); body != "[]\n" {
		t.Errorf("expected no round, got %s", body)
	}
	if code := get("last").Code; code != http.StatusBadRequest {
		t.Errorf("expected 400, got %d", code)
	}
}
