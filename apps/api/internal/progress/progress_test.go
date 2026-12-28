package progress

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func points(values ...float64) []Point {
	list := []Point{}
	for i, value := range values {
		list = append(list, Point{Value: value, Of: 20, MatchType: "official", PlayedAt: time.Date(2026, 1, 1+i, 20, 0, 0, 0, time.UTC)})
	}
	return list
}

func TestTrend(t *testing.T) {
	for name, tc := range map[string]struct {
		higher bool
		points []Point
		want   Change
	}{
		"clear progress":      {true, points(40, 42, 41, 43, 60, 62, 61, 63), Better},
		"clear drop":          {true, points(60, 62, 61, 63, 40, 42, 41, 43), Worse},
		"lower is better":     {false, points(60, 62, 61, 63, 40, 42, 41, 43), Better},
		"ups and downs":       {true, points(40, 60, 45, 62, 58, 41, 63, 47), Unclear},
		"never moves":         {true, points(50, 50, 50, 50, 50, 50), Unclear},
		"not enough matches":  {true, points(10, 10, 90, 90), TooFew},
		"a single match":      {true, points(10), TooFew},
		"without any matches": {true, points(), TooFew},
	} {
		statistic := Statistic{HigherIsBetter: tc.higher, MinSample: 5, Points: tc.points}
		statistic.follow()
		if statistic.Official.Change != tc.want {
			t.Errorf("%s: expected %s, got %+v", name, tc.want, statistic.Official)
		}
	}
}

func TestOfficialsAndPracticesAreApart(t *testing.T) {
	practice := points(10, 20)
	for i := range practice {
		practice[i].MatchType = "scrim"
	}
	statistic := Statistic{HigherIsBetter: true, MinSample: 5, Points: append(points(80, 90), practice...)}
	statistic.follow()
	if *statistic.Official.Now != 90 || *statistic.Practice.Now != 20 || *statistic.Practice.Before != 10 {
		t.Errorf("unexpected trends: %+v and %+v", statistic.Official, statistic.Practice)
	}
}

func TestMeanWeighsMatches(t *testing.T) {
	if value, of := mean([]Point{{Value: 100, Of: 1}, {Value: 0, Of: 9}}); value != 10 || of != 10 {
		t.Errorf("got %f of %d", value, of)
	}
}

func TestGoalStates(t *testing.T) {
	day := func(n int) time.Time { return time.Date(2026, 1, n, 0, 0, 0, 0, time.UTC) }
	// Matches on January 1 to 6, at 20:00.
	statistic := Statistic{HigherIsBetter: true, MinSample: 30, Points: points(40, 42, 41, 60, 62, 90)}
	for name, tc := range map[string]struct {
		target float64
		dueOn  int
		now    int
		want   State
	}{
		"reached":                     {61, 5, 6, Reached},
		"a match after the deadline":  {70, 5, 7, Missed},
		"still time":                  {80, 20, 7, InProgress},
		"one match is not enough yet": {50, 4, 4, Waiting},
		"nothing more came":           {50, 4, 9, Missed},
	} {
		goal := Goal{Target: tc.target, DueOn: day(tc.dueOn), CreatedAt: day(4)}
		goal.check(statistic, day(tc.now))
		if goal.State != tc.want || goal.Trend.BeforeMatches != 3 {
			t.Errorf("%s: expected %s, got %+v", name, tc.want, goal)
		}
	}
	lower := Goal{Target: 50, DueOn: day(5), CreatedAt: day(4)}
	lower.check(Statistic{MinSample: 30, Points: statistic.Points}, day(6))
	if lower.State != Missed {
		t.Errorf("61 is above a target of 50 that has to go down: %+v", lower)
	}
}

const progressSeed = `
INSERT INTO teams (id, name) VALUES (1, 'Us');
INSERT INTO team_members (team_id, steamid, role) SELECT 1, n, CASE WHEN n = 11 THEN 'captain' END FROM generate_series(11, 15) n;
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name, match_type, played_at)
	SELECT d, 'b', 'demo' || d, 13, 7, (SELECT jsonb_agg(jsonb_build_object('steamid', n, 'name', 'p' || n, 'team_number', 2)) FROM generate_series(11, 15) n),
		'[]', 'de_nuke', CASE d WHEN 1 THEN 'scrim' ELSE 'official' END, now() + make_interval(days => d - 2)
	FROM generate_series(1, 2) d;
INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1), (2, 1);
INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr, rounds, deaths) SELECT d, 11, 0.7, 0.7, 60 + d * 10, 1, 75, 10, 7 FROM generate_series(1, 2) d;
INSERT INTO demo_rounds (demo_id, round, duration_seconds, winner, t_team_number, t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
	SELECT d, n, 70, CASE WHEN n <= d THEN 'attack' ELSE 'defense' END, 2, 0, 0, 'pistol', 0, 0, 'pistol' FROM generate_series(1, 2) d, generate_series(1, 4) n;
INSERT INTO demo_player_rounds (demo_id, round, steamid, team, equipment, money)
	SELECT d, n, p, 'attack', 0, 0 FROM generate_series(1, 2) d, generate_series(1, 4) n, generate_series(11, 15) p;`

func request(pool *pgxpool.Pool, handler http.HandlerFunc, goalID, query, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/?"+query, strings.NewReader(body))
	r.SetPathValue("id", "1")
	r.SetPathValue("goalId", goalID)
	r = r.WithContext(access.WithViewer(context.Background(), access.Viewer{SteamID: 11}))
	response := httptest.NewRecorder()
	handler(response, r)
	return response
}

func load(t *testing.T, pool *pgxpool.Pool, query string) Progress {
	t.Helper()
	response := request(pool, NewHandler(pool), "", query, "")
	var progress Progress
	if err := json.Unmarshal(response.Body.Bytes(), &progress); err != nil {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	return progress
}

func TestProgress(t *testing.T) {
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), progressSeed); err != nil {
		t.Fatal(err)
	}
	find := func(progress Progress, id string) Statistic {
		t.Helper()
		for _, statistic := range progress.Statistics {
			if statistic.ID == id {
				return statistic
			}
		}
		t.Fatalf("no %s", id)
		return Statistic{}
	}

	if pistols := find(load(t, pool, ""), "pistols"); len(pistols.Points) != 2 || pistols.Points[0].Value != 25 || pistols.Points[1].Value != 50 || pistols.Points[0].MatchType != "scrim" {
		t.Errorf("unexpected curve of the team: %+v", pistols)
	}
	if kast := find(load(t, pool, "player=11"), "kast"); len(kast.Points) != 2 || kast.Points[1].Value != 80 {
		t.Errorf("unexpected curve of the player: %+v", kast)
	}
	if code := request(pool, NewHandler(pool), "", "player=99", "").Code; code != http.StatusNotFound {
		t.Errorf("someone else's progress must not show, got %d", code)
	}

	due := time.Now().AddDate(0, 0, 10).Format(time.DateOnly)
	for body, want := range map[string]int{
		`{"stat": "pistols", "target": 60, "dueOn": "` + due + `"}`:                http.StatusCreated,
		`{"stat": "kast", "target": 75, "dueOn": "` + due + `", "playerId": "11"}`: http.StatusCreated,
		`{"stat": "kast", "target": 75, "dueOn": "` + due + `"}`:                   http.StatusBadRequest,
		`{"stat": "kast", "target": 75, "dueOn": "` + due + `", "playerId": "99"}`: http.StatusBadRequest,
		`{"stat": "pistols", "target": -1, "dueOn": "` + due + `"}`:                http.StatusBadRequest,
		`{"stat": "pistols", "target": 60, "dueOn": "2020-01-01"}`:                 http.StatusBadRequest,
		`{"stat": "pistols", "target": 60, "dueOn": "soon"}`:                       http.StatusBadRequest,
	} {
		if response := request(pool, NewCreateGoalHandler(pool), "", "", body); response.Code != want {
			t.Errorf("%s: expected %d, got %d %s", body, want, response.Code, response.Body)
		}
	}
	team, player := load(t, pool, "").Goals, load(t, pool, "player=11").Goals
	if len(team) != 1 || team[0].Stat != "pistols" || team[0].State != Waiting || len(player) != 1 || player[0].Stat != "kast" {
		t.Fatalf("unexpected goals: %+v and %+v", team, player)
	}
	for _, want := range []int{http.StatusNoContent, http.StatusNotFound} {
		if code := request(pool, NewDeleteGoalHandler(pool), team[0].ID, "", "").Code; code != want {
			t.Errorf("expected %d, got %d", want, code)
		}
	}
}
