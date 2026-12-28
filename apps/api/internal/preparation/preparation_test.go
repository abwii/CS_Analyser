package preparation

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

// Team 1 follows team 2. They met on Nuke on the day of the match, and the
// opponent alone played Nuke the month before.
const seed = `
INSERT INTO teams (id, name, owner_team_id) VALUES (1, 'Us', NULL), (2, 'Them', 1), (3, 'Others', NULL);
INSERT INTO team_members (team_id, steamid, role) VALUES (1, 11, 'captain'), (1, 12, 'player'), (1, 13, NULL),
	(2, 21, NULL), (2, 22, NULL), (2, 23, NULL);
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name, played_at) VALUES
	(1, 'b', 'before', 13, 4, '[{"steamid": 21, "name": "x", "team_number": 2}, {"steamid": 22, "name": "y", "team_number": 2},
		{"steamid": 23, "name": "z", "team_number": 2}]', '[]', 'de_nuke', '2026-05-01T20:00:00Z'),
	(2, 'b', 'match', 13, 9, '[{"steamid": 11, "name": "a", "team_number": 2}, {"steamid": 12, "name": "b", "team_number": 2},
		{"steamid": 13, "name": "c", "team_number": 2}, {"steamid": 21, "name": "x", "team_number": 3},
		{"steamid": 22, "name": "y", "team_number": 3}, {"steamid": 23, "name": "z", "team_number": 3}]', '[]', 'de_nuke', '2026-06-01T00:00:00Z');
INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1), (2, 1);
INSERT INTO demo_rounds (demo_id, round, duration_seconds, winner, t_team_number, bomb_site, bomb_planted_seconds,
	t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
SELECT 1, n, 90, 'attack', 2, 'A', 40, 25000, 0, 'full', 25000, 0, 'full' FROM generate_series(1, 5) AS n
UNION ALL SELECT 2, n, 90, 'attack', 3, 'B', 40, 25000, 0, 'full', 25000, 0, 'full' FROM generate_series(1, 5) AS n;`

var (
	captain = access.Viewer{SteamID: 11}
	player  = access.Viewer{SteamID: 12}
	mapPool = []string{"de_ancient", "de_anubis", "de_dust2", "de_inferno", "de_mirage", "de_nuke", "de_train"}
)

func activeMaps(context.Context) ([]string, error) { return mapPool, nil }

func send(viewer access.Viewer, handler http.HandlerFunc, matchID, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	r.SetPathValue("id", "1")
	r.SetPathValue("matchId", matchID)
	response := httptest.NewRecorder()
	handler(response, r.WithContext(access.WithViewer(r.Context(), viewer)))
	return response
}

func newMatch(t *testing.T) (*pgxpool.Pool, string) {
	t.Helper()
	pool := testdb.New(t)
	if _, err := pool.Exec(context.Background(), seed); err != nil {
		t.Fatal(err)
	}
	response := send(captain, NewCreateHandler(pool), "", body("2", "BO1", `[]`))
	var created struct{ ID string }
	if err := json.Unmarshal(response.Body.Bytes(), &created); err != nil || response.Code != http.StatusCreated {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	return pool, created.ID
}

func body(opponent, format, maps string) string {
	return fmt.Sprintf(
		`{"opponentId": %q, "scheduledAt": "2026-06-01T19:00:00Z", "format": %q, "vetoOrder": "esl", "startsVeto": true, "maps": %s}`,
		opponent, format, maps,
	)
}

func get(t *testing.T, pool *pgxpool.Pool, viewer access.Viewer, matchID string) Preparation {
	t.Helper()
	response := send(viewer, NewHandler(pool, activeMaps), matchID, "")
	var preparation Preparation
	if err := json.Unmarshal(response.Body.Bytes(), &preparation); err != nil {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	return preparation
}

func TestPreparationFollowsAMatch(t *testing.T) {
	pool, matchID := newMatch(t)

	p := get(t, pool, player, matchID)
	if p.OpponentName != "Them" || p.Role != access.Player || p.OpponentRoster != 3 || p.OpponentMatches != 2 || p.OwnMatches != 1 {
		t.Fatalf("unexpected preparation: %+v", p)
	}
	if len(p.MapPlans) != 7 || p.Veto == nil || len(p.Veto.Steps) != 6 {
		t.Fatalf("expected a full veto plan, got %+v", p.Veto)
	}

	if len(p.Played) != 1 {
		t.Fatalf("expected the demo of the match, got %+v", p.Played)
	}
	played := p.Played[0]
	if played.DemoID != "2" || played.OwnScore != 13 || played.OpponentScore != 9 {
		t.Fatalf("unexpected result: %+v", played)
	}
	if len(played.Report.ExpectedRounds) != 5 || len(played.Report.PlayedRounds) != 5 || len(played.Report.Comparisons) != 2 {
		t.Fatalf("unexpected report: %+v", played.Report)
	}
	if a := played.Report.Comparisons[0]; a.Site != "A" || *a.Expected.Percent != 100 || *a.Played.Percent != 0 {
		t.Fatalf("they always went A before and never did in the match, got %+v", a)
	}

	instructions := `[{"side": "ct", "text": " Watch A ", "followed": null}, {"side": "t", "text": "Fast B", "followed": true}]`
	if response := send(captain, NewInstructionsHandler(pool), matchID, instructions); response.Code != http.StatusNoContent {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	if response := send(captain, NewUpdateHandler(pool), matchID, body("2", "BO3", `["de_nuke", "de_mirage"]`)); response.Code != http.StatusNoContent {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	p = get(t, pool, captain, matchID)
	if len(p.Instructions) != 2 || p.Instructions[0].Side != "t" || !*p.Instructions[0].Followed || p.Instructions[1].Text != "Watch A" {
		t.Fatalf("unexpected instructions: %+v", p.Instructions)
	}
	if p.Format != "BO3" || len(p.Maps) != 2 || p.Maps[0] != "de_nuke" {
		t.Fatalf("unexpected match: %+v", p.Match)
	}

	if response := send(captain, NewDeleteHandler(pool), matchID, ""); response.Code != http.StatusNoContent {
		t.Fatal(response.Code)
	}
	if response := send(captain, NewHandler(pool, activeMaps), matchID, ""); response.Code != http.StatusNotFound {
		t.Fatalf("expected the match to be gone, got %d", response.Code)
	}
}

func TestMatchesAreListedForTheTeamOnly(t *testing.T) {
	pool, _ := newMatch(t)
	for viewer, want := range map[access.Viewer]int{captain: 1, player: 1, {SteamID: 13}: 0, {SteamID: 99}: 0, {Admin: true}: 1} {
		var matches []Match
		response := send(viewer, NewListHandler(pool), "", "")
		if err := json.Unmarshal(response.Body.Bytes(), &matches); err != nil || len(matches) != want {
			t.Errorf("%+v: expected %d matches, got %s", viewer, want, response.Body)
		}
	}
}

func TestInvalidInputIsRefused(t *testing.T) {
	pool, matchID := newMatch(t)
	for name, input := range map[string]string{
		"a team that is not followed":  body("3", "BO1", `[]`),
		"itself":                       body("1", "BO1", `[]`),
		"an unknown format":            body("2", "BO5", `[]`),
		"two maps in a best of one":    body("2", "BO1", `["de_nuke", "de_mirage"]`),
		"the same map twice":           body("2", "BO3", `["de_nuke", "de_nuke"]`),
		"no date":                      `{"opponentId": "2", "format": "BO1", "vetoOrder": "esl"}`,
		"an unknown order of bans":     strings.Replace(body("2", "BO1", `[]`), "esl", "random", 1),
		"something that is not a body": `[]`,
	} {
		if response := send(captain, NewCreateHandler(pool), "", input); response.Code != http.StatusBadRequest {
			t.Errorf("%s: expected 400, got %d", name, response.Code)
		}
	}

	line := `{"side": "t", "text": "x"}`
	for name, input := range map[string]string{
		"four instructions": "[" + strings.Join([]string{line, line, line, line}, ",") + "]",
		"an empty one":      `[{"side": "t", "text": " "}]`,
		"no side":           `[{"text": "x"}]`,
		"a novel":           `[{"side": "t", "text": "` + strings.Repeat("x", 201) + `"}]`,
	} {
		if response := send(captain, NewInstructionsHandler(pool), matchID, input); response.Code != http.StatusBadRequest {
			t.Errorf("%s: expected 400, got %d", name, response.Code)
		}
	}
	if response := send(captain, NewInstructionsHandler(pool), "999", `[]`); response.Code != http.StatusNotFound {
		t.Errorf("expected 404 for an unknown match, got %d", response.Code)
	}
}
