package strats

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/signature"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

// The team plays T in every round of demo 1: B through Ramp in odd rounds, A
// through Main in even ones. Demo 2 is not one of the team.
const recognitionSeed = `
INSERT INTO teams (id, name) VALUES (1, 'Us');
INSERT INTO team_members (team_id, steamid, role) SELECT 1, n, CASE WHEN n = 11 THEN 'captain' END FROM generate_series(11, 15) n;
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name) VALUES
	(1, 'b', 'ours', 13, 4, (SELECT jsonb_agg(jsonb_build_object('steamid', n, 'name', 'p' || n, 'team_number', 2)) FROM generate_series(11, 15) n), '[]', 'de_nuke'),
	(2, 'b', 'other', 13, 4, '[]', '[]', 'de_nuke');
INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1), (2, 1);
INSERT INTO demo_rounds (demo_id, round, duration_seconds, t_team_number, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
	SELECT d, n, 70, 2, 0, 0, 'full', 0, 0, 'full' FROM generate_series(1, 2) d, generate_series(1, 6) n;
INSERT INTO demo_player_rounds (demo_id, round, steamid, team, equipment, money)
	SELECT 1, n, p, 'attack', 0, 0 FROM generate_series(1, 6) n, generate_series(11, 15) p;
INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z, round_seconds, callout)
	SELECT 1, p, n, s * 64, 'attack', CASE WHEN s < 10 THEN 0 WHEN n % 2 = 1 THEN 3000 ELSE -3000 END, 0, 0, s,
		CASE WHEN s < 10 THEN 'TSpawn' WHEN n % 2 = 1 THEN 'Ramp' ELSE 'Main' END
	FROM generate_series(1, 6) n, generate_series(11, 15) p, generate_series(0, 68, 2) s;`

func recognise(t *testing.T, pool *pgxpool.Pool, demo string) Recognition {
	t.Helper()
	response := send(pool, NewRecognitionHandler(pool), "1", "", "demo="+demo, "")
	var recognition Recognition
	if err := json.Unmarshal(response.Body.Bytes(), &recognition); err != nil {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	return recognition
}

func TestRecognition(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), recognitionSeed); err != nil {
		t.Fatal(err)
	}
	final := func(round RecognisedRound) Checkpoint { return round.Checkpoints[len(round.Checkpoints)-1] }

	rounds := recognise(t, pool, "1").Rounds
	if len(rounds) != 6 || rounds[0].Side != "t" || final(rounds[0]).StratID != "" || len(final(rounds[0]).Guesses) != 0 {
		t.Fatalf("nothing can be recognised with an empty book: %+v", rounds)
	}
	if recognition := recognise(t, pool, "2"); recognition.Played || len(recognition.Rounds) != 0 {
		t.Errorf("the team did not play this demo: %+v", recognition)
	}

	add := func(name, round string) string {
		t.Helper()
		body := `{"mapName": "de_nuke", "side": "t", "type": "execute", "name": "` + name + `", "source": {"demoId": "1", "round": ` + round + `}}`
		response := send(pool, NewCreateHandler(pool), "1", "", "", body)
		var created struct{ ID string }
		if err := json.Unmarshal(response.Body.Bytes(), &created); err != nil {
			t.Fatalf("%d %s", response.Code, response.Body)
		}
		return created.ID
	}
	ramp := add("Ramp", "1")

	// Old rounds are recognised as soon as the book knows the strat.
	rounds = recognise(t, pool, "1").Rounds
	third := final(rounds[2])
	if third.StratID != ramp || third.Guesses[0].Reasons[0] != (signature.Reason{Kind: signature.ZoneReason, Zone: "Ramp", Players: 5}) {
		t.Errorf("round 3 is the same strat as round 1: %+v", third)
	}
	if unknown := final(rounds[1]); unknown.StratID != "" || len(unknown.Guesses) != 1 {
		t.Errorf("round 2 is something else: %+v", unknown)
	}
	for i := 1; i < len(rounds[2].Checkpoints); i++ {
		if rounds[2].Checkpoints[i].Guesses[0].Confidence < rounds[2].Checkpoints[i-1].Guesses[0].Confidence {
			t.Errorf("confidence must grow with time: %+v", rounds[2].Checkpoints)
		}
	}
	if own := final(rounds[0]); own.StratID != "" {
		t.Errorf("a round must not recognise itself: %+v", own)
	}

	confirm := func(round, stratID string) int {
		return send(pool, NewConfirmHandler(pool), "1", "", "", `{"demoId": "1", "round": `+round+`, "stratId": "`+stratID+`"}`).Code
	}
	main := add("Main", "2")
	for _, tc := range []struct {
		round, stratID string
		want           int
	}{
		{"3", ramp, http.StatusNoContent}, {"4", main, http.StatusNoContent}, {"5", None, http.StatusNoContent},
		{"9", ramp, http.StatusBadRequest}, {"3", "999", http.StatusBadRequest}, {"3", "x", http.StatusBadRequest},
	} {
		if got := confirm(tc.round, tc.stratID); got != tc.want {
			t.Errorf("round %s as %s: expected %d, got %d", tc.round, tc.stratID, tc.want, got)
		}
	}
	accuracy := func() string { return send(pool, NewAccuracyHandler(pool), "1", "", "", "").Body.String() }
	if got := accuracy(); got != `{"checked":3,"named":3,"right":2}`+"\n" {
		t.Errorf("a strat announced on a round that is none is a mistake, got %s", got)
	}
	if rounds := recognise(t, pool, "1").Rounds; rounds[4].Confirmed != None || rounds[3].Confirmed != main || final(rounds[5]).StratID != main {
		t.Errorf("unexpected rounds: %+v", rounds)
	}
	if code := confirm("5", ""); code != http.StatusNoContent {
		t.Errorf("got %d", code)
	}
	if got := accuracy(); got != `{"checked":2,"named":2,"right":2}`+"\n" {
		t.Errorf("a correction can be taken back, got %s", got)
	}
}

func TestAWrittenPlanIsRecognisedToo(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), recognitionSeed); err != nil {
		t.Fatal(err)
	}
	role := `{"steps": [{"seconds": 10, "kind": "move", "place": "Ramp"}, {"seconds": 55, "kind": "move", "place": "Ramp"}]}`
	body := `{"mapName": "de_nuke", "side": "t", "type": "execute", "name": "Ramp", "roles": [` + role + `,` + role + `,` + role + `,` + role + `,` + role + `]}`
	if response := send(pool, NewCreateHandler(pool), "1", "", "", body); response.Code != http.StatusCreated {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	rounds := recognise(t, pool, "1").Rounds
	for i, round := range rounds {
		if known := round.Checkpoints[3].StratID != ""; known != (i%2 == 0) {
			t.Errorf("round %d: unexpected answer %+v", round.Round, round.Checkpoints[3])
		}
	}
}
