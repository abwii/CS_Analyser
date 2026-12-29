package practices

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

const seed = `
INSERT INTO teams (id, name) VALUES (1, 'Home'), (3, 'Strangers');
INSERT INTO teams (id, name, owner_team_id) VALUES (2, 'Rivals', 1);
INSERT INTO team_members (team_id, steamid, role) VALUES (1, 10, 'coach'), (1, 11, 'player'), (1, 12, NULL), (3, 30, 'captain');
INSERT INTO strats (id, team_id, map_name, side, type, name) VALUES
	(5, 1, 'de_dust2', 't', 'execute', 'A split'), (6, 1, 'de_dust2', 't', 'rush', 'B rush'), (7, 1, 'de_dust2', 't', 'default', 'Slow');
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name, match_type, played_at) VALUES
	(1, 'b', 'k1', 7, 13, '[]', '[]', 'de_dust2', 'scrim', '2026-03-10 21:00Z'),
	(2, 'b', 'k2', 13, 2, '[]', '[]', 'de_dust2', 'official', '2026-03-10 21:00Z'),
	(3, 'b', 'k3', 13, 2, '[]', '[]', 'de_mirage', 'scrim', '2026-03-10 21:00Z'),
	(4, 'b', 'k4', 13, 2, '[]', '[]', 'de_dust2', 'scrim', '2026-03-11 20:30Z'),
	(5, 'b', 'k5', 13, 2, '[]', '[]', 'de_dust2', 'scrim', '2026-03-01 20:30Z');
INSERT INTO demo_teams (demo_id, team_id, team_number) SELECT n, 1, 2 FROM generate_series(1, 5) n;
INSERT INTO demo_access (demo_id, team_id) SELECT n, 1 FROM generate_series(1, 5) n;
INSERT INTO demo_rounds (demo_id, round, winner, duration_seconds, t_team_number, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
	SELECT d, n, CASE WHEN n = 1 THEN 'attack' ELSE 'defense' END, 60, 2, 0, 0, 'pistol', 0, 0, 'pistol' FROM generate_series(1, 5) d, generate_series(1, 4) n;
INSERT INTO round_strats (team_id, demo_id, round, strat_id) VALUES (1, 1, 1, 5), (1, 1, 2, 5), (1, 1, 3, 7), (1, 1, 4, NULL);
`

func TestPractices(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), seed); err != nil {
		t.Fatal(err)
	}
	guard := access.Guard{Pool: pool}
	mux := http.NewServeMux()
	mux.Handle("GET /practices", guard.SignedIn(NewListHandler(pool)))
	mux.Handle("POST /teams/{id}/practices", guard.ManageTeam(NewCreateHandler(pool)))
	mux.Handle("GET /teams/{id}/practices/{practiceId}", guard.ReadTeam(NewHandler(pool)))
	mux.Handle("PUT /teams/{id}/practices/{practiceId}", guard.ManageTeam(NewUpdateHandler(pool)))
	mux.Handle("DELETE /teams/{id}/practices/{practiceId}", guard.ManageTeam(NewDeleteHandler(pool)))
	mux.Handle("PUT /teams/{id}/practices/{practiceId}/presence", guard.ReadTeam(NewPresenceHandler(pool)))
	call := func(method, path, body string, steamID int64) (int, string) {
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, request.WithContext(access.WithViewer(request.Context(), access.Viewer{SteamID: steamID})))
		return recorder.Code, recorder.Body.String()
	}

	const (
		coach, player, stranger = 10, 11, 30
		first                   = `{"scheduledAt":"2026-03-10T20:00:00Z","opponent":" Mix ","mapName":"de_dust2","goal":"Win pistols","measure":"pistols","program":[{"title":"A split","stratId":"5","minutes":10},{"title":"B rush","stratId":"6"}]}`
		second                  = `{"scheduledAt":"2026-03-11T20:00:00Z"}`
	)
	for _, step := range []struct {
		name, method, path, body string
		viewer                   int64
		want                     int
	}{
		{"a player plans", "POST", "/teams/1/practices", first, player, http.StatusForbidden},
		{"no date", "POST", "/teams/1/practices", `{"goal":"x"}`, coach, http.StatusBadRequest},
		{"an unknown measure", "POST", "/teams/1/practices", `{"scheduledAt":"2026-03-10T20:00:00Z","measure":"luck"}`, coach, http.StatusBadRequest},
		{"a part without a title", "POST", "/teams/1/practices", `{"scheduledAt":"2026-03-10T20:00:00Z","program":[{"title":" "}]}`, coach, http.StatusBadRequest},
		{"for an opponent", "POST", "/teams/2/practices", second, coach, http.StatusBadRequest},
		{"the first", "POST", "/teams/1/practices", first, coach, http.StatusCreated},
		{"the second", "POST", "/teams/1/practices", second, coach, http.StatusCreated},
		{"a player answers", "PUT", "/teams/1/practices/1/presence", `{"answer":"maybe"}`, player, http.StatusNoContent},
		{"and changes their mind", "PUT", "/teams/1/practices/1/presence", `{"answer":"yes"}`, player, http.StatusNoContent},
		{"an unknown answer", "PUT", "/teams/1/practices/1/presence", `{"answer":"later"}`, player, http.StatusBadRequest},
		{"a player for another", "PUT", "/teams/1/practices/1/presence", `{"playerId":"10","answer":"no"}`, player, http.StatusForbidden},
		{"a coach for another", "PUT", "/teams/1/practices/1/presence", `{"playerId":"12","answer":"no"}`, coach, http.StatusNoContent},
		{"for someone unknown", "PUT", "/teams/1/practices/1/presence", `{"playerId":"99","answer":"no"}`, coach, http.StatusNotFound},
		{"a stranger reads", "GET", "/teams/1/practices/1", "", stranger, http.StatusNotFound},
		{"through their team", "GET", "/teams/3/practices/1", "", stranger, http.StatusNotFound},
		{"a stranger changes", "PUT", "/teams/3/practices/1", second, stranger, http.StatusNotFound},
		{"a stranger deletes", "DELETE", "/teams/3/practices/1", "", stranger, http.StatusNotFound},
	} {
		if code, body := call(step.method, step.path, step.body, step.viewer); code != step.want {
			t.Errorf("%s: got %d %s, want %d", step.name, code, body, step.want)
		}
	}

	var list []Practice
	_, body := call("GET", "/practices", "", player)
	if err := json.Unmarshal([]byte(body), &list); err != nil || len(list) != 2 {
		t.Fatalf("got %s, %v, want two practices", body, err)
	}
	if got := list[1]; got.Opponent != "Mix" || got.Coming != 1 || got.Answer != "yes" || got.Role != access.Player {
		t.Errorf("got %+v", got)
	}
	if _, body := call("GET", "/practices", "", stranger); strings.TrimSpace(body) != "[]" {
		t.Errorf("a stranger sees %s", body)
	}

	// Demo 1 only: the others are an official, another map, the next practice
	// and one from long before.
	var details Details
	_, body = call("GET", "/teams/1/practices/1", "", player)
	if err := json.Unmarshal([]byte(body), &details); err != nil {
		t.Fatalf("%v in %s", err, body)
	}
	if len(details.Review.Demos) != 1 || details.Review.Demos[0].ID != "1" || details.Review.Demos[0].OwnScore != 7 {
		t.Fatalf("got the demos %+v, want the first", details.Review.Demos)
	}
	if len(details.Players) != 3 || details.Players[1].Answer != "yes" || details.Players[2].Answer != "no" {
		t.Errorf("got the players %+v", details.Players)
	}
	type outcome struct {
		name        string
		planned     bool
		played, won int
	}
	got := []outcome{}
	for _, strat := range details.Review.Strats {
		got = append(got, outcome{strat.Name, strat.Planned, len(strat.Rounds), len(strat.Won.Rounds)})
	}
	want := []outcome{{"A split", true, 2, 1}, {"B rush", true, 0, 0}, {"Slow", false, 1, 0}}
	if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] || got[2] != want[2] {
		t.Errorf("got the strats %+v, want %+v", got, want)
	}
	if goal := details.Review.Goal; goal == nil || goal.Now.Of != 4 || goal.Now.Count != 1 || goal.Before.Of != 4 || goal.Matches != 1 {
		t.Errorf("got the goal %+v", details.Review.Goal)
	}

	if code, _ := call("DELETE", "/teams/1/practices/1", "", coach); code != http.StatusNoContent {
		t.Errorf("got %d when deleting", code)
	}
}
