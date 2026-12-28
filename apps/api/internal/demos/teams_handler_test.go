package demos

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func insertDemo(t *testing.T, pool *pgxpool.Pool, key string) string {
	t.Helper()
	players := make([]string, 10)
	for i := range players {
		players[i] = fmt.Sprintf(`{"steamid": %d, "name": "p%d", "team_number": %d}`, i+1, i+1, 2+i/5)
	}
	var id string
	err := pool.QueryRow(
		context.Background(),
		`INSERT INTO demos (s3_bucket, s3_key, team_t_score, team_ct_score, winner, players, kills, map_name)
		VALUES ('b', $1, 13, 7, 'T', $2::jsonb, '[]', 'de_mirage') RETURNING id::text`,
		key, "["+strings.Join(players, ",")+"]",
	).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func insertTeam(t *testing.T, pool *pgxpool.Pool, name string, members ...int64) string {
	t.Helper()
	var id string
	err := pool.QueryRow(
		context.Background(),
		`WITH team AS (INSERT INTO teams (name) VALUES ($1) RETURNING id),
		members AS (INSERT INTO team_members (team_id, steamid) SELECT team.id, m FROM team, unnest($2::bigint[]) m)
		SELECT id::text FROM team`,
		name, members,
	).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func asAdmin(req *http.Request) *http.Request {
	return req.WithContext(access.WithViewer(req.Context(), access.Viewer{Admin: true}))
}

func putTeams(pool *pgxpool.Pool, demoID, body string) int {
	req := httptest.NewRequest(http.MethodPut, "/admin/demos/"+demoID+"/teams", strings.NewReader(body))
	req.SetPathValue("id", demoID)
	recorder := httptest.NewRecorder()
	NewUpdateTeamsHandler(pool)(recorder, asAdmin(req))
	return recorder.Code
}

func sides(t *testing.T, pool *pgxpool.Pool) (tSide, ctSide string) {
	t.Helper()
	page, err := loadDemos(context.Background(), pool, access.Viewer{Admin: true}, 1, 20)
	if err != nil {
		t.Fatal(err)
	}
	describe := func(side DemoSide) string {
		parts := []string{}
		for _, team := range side.Teams {
			parts = append(parts, team.Name+":"+team.Source)
		}
		return strings.Join(parts, ",")
	}
	return describe(page.Demos[0].T), describe(page.Demos[0].CT)
}

func TestTeamsAreDetectedFromRosters(t *testing.T) {
	pool := testdb.New(t)
	insertDemo(t, pool, "a")
	insertTeam(t, pool, "Three", 1, 2, 3, 99)
	insertTeam(t, pool, "Two", 6, 7, 98)

	tSide, ctSide := sides(t, pool)
	if tSide != "Three:roster" || ctSide != "" {
		t.Fatalf("expected only the 3-member match, got T=%q CT=%q", tSide, ctSide)
	}
}

func TestManualTagsOverrideRosters(t *testing.T) {
	pool := testdb.New(t)
	demoID := insertDemo(t, pool, "a")
	insertTeam(t, pool, "Roster", 1, 2, 3)
	manual := insertTeam(t, pool, "Manual")

	if code := putTeams(pool, demoID, `{"t":"`+manual+`"}`); code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", code)
	}
	if tSide, _ := sides(t, pool); tSide != "Manual:manual" {
		t.Fatalf("expected the manual tag to win, got %q", tSide)
	}

	if code := putTeams(pool, demoID, `{}`); code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", code)
	}
	if tSide, _ := sides(t, pool); tSide != "Roster:roster" {
		t.Fatalf("expected roster detection once the tag is cleared, got %q", tSide)
	}
}

func TestUpdateTeamsRejectsInvalidInput(t *testing.T) {
	pool := testdb.New(t)
	demoID := insertDemo(t, pool, "a")
	team := insertTeam(t, pool, "Team")

	cases := []struct {
		name, demoID, body string
		want               int
	}{
		{"same team twice", demoID, `{"t":"` + team + `","ct":"` + team + `"}`, http.StatusBadRequest},
		{"non numeric team", demoID, `{"t":"abc"}`, http.StatusBadRequest},
		{"unknown team", demoID, `{"t":"999999"}`, http.StatusNotFound},
		{"unknown demo", "999999", `{}`, http.StatusNotFound},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if code := putTeams(pool, tc.demoID, tc.body); code != tc.want {
				t.Fatalf("expected %d, got %d", tc.want, code)
			}
		})
	}
}
