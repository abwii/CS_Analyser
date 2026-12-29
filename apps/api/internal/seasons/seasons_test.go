package seasons

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

// Four matches of team 1, and one of its opponent, team 2.
const seed = `
INSERT INTO teams (id, name, owner_team_id) VALUES (1, 'Home', NULL), (2, 'Rivals', 1), (3, 'Others', NULL);
INSERT INTO demos (id, s3_bucket, s3_key, map_name, team_t_score, team_ct_score, players, kills, played_at, match_type) VALUES
	(1, 'b', '1', 'de_nuke', 13, 5, '[]', '[]', '2026-01-10 20:00Z', 'official'),
	(2, 'b', '2', 'de_nuke', 13, 8, '[]', '[]', '2026-01-31 23:30Z', 'official'),
	(3, 'b', '3', 'de_dust2', 2, 13, '[]', '[]', '2026-01-15', 'scrim'),
	(4, 'b', '4', 'de_dust2', 13, 0, '[]', '[]', '2026-02-01 00:30Z', 'official'),
	(5, 'b', '5', 'de_dust2', 13, 0, '[]', '[]', '2026-01-12', 'official');
INSERT INTO demo_teams (demo_id, team_number, team_id) VALUES
	(1, 2, 1), (1, 3, 2), (2, 3, 1), (3, 2, 1), (4, 2, 1), (5, 2, 2);
INSERT INTO demo_access (demo_id, team_id) VALUES (1, 1), (2, 1), (3, 1), (4, 1), (5, 1);`

func call(t *testing.T, handler http.HandlerFunc, teamID, seasonID, body string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	request.SetPathValue("id", teamID)
	request.SetPathValue("seasonId", seasonID)
	recorder := httptest.NewRecorder()
	handler(recorder, request.WithContext(access.WithViewer(request.Context(), access.Viewer{Admin: true})))
	return recorder
}

func TestSeasons(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, seed); err != nil {
		t.Fatal(err)
	}
	save := NewSaveHandler(pool)
	const january = `{"competition":" League ","name":"S1","startsOn":"2026-01-01","endsOn":"2026-01-31","fill":true}`

	created := call(t, save, "1", "", january)
	var answer struct{ ID string }
	if err := json.Unmarshal(created.Body.Bytes(), &answer); err != nil || created.Code != http.StatusCreated {
		t.Fatalf("expected a new season, got %d %s", created.Code, created.Body)
	}
	if code := call(t, save, "1", "", january).Code; code != http.StatusConflict {
		t.Errorf("expected a conflict for the same season, got %d", code)
	}
	if code := call(t, save, "2", "", january).Code; code != http.StatusNotFound {
		t.Errorf("an opponent has no season of its own, got %d", code)
	}
	for _, body := range []string{
		`{"competition":"","startsOn":"2026-01-01","endsOn":"2026-01-31"}`,
		`{"competition":"Cup","startsOn":"2026-01-01"}`,
		`{"competition":"Cup","startsOn":"2026-02-01","endsOn":"2026-01-31"}`,
	} {
		if code := call(t, save, "1", "", body).Code; code != http.StatusBadRequest {
			t.Errorf("%s: expected 400, got %d", body, code)
		}
	}

	// The officials of January that the team played: neither the scrim, nor the
	// match of February, nor the one of the opponent.
	var report Report
	if err := json.Unmarshal(call(t, NewReportHandler(pool), "1", answer.ID, "").Body.Bytes(), &report); err != nil {
		t.Fatal(err)
	}
	if report.Competition != "League" || report.Matches != 2 || report.EndsOn != "2026-01-31" || len(report.Results) != 2 {
		t.Fatalf("unexpected season: %+v", report)
	}
	if last, first := report.Results[0], report.Results[1]; last.OwnScore != 8 || last.OpponentScore != 13 || first.Opponent != "Rivals" || last.Opponent != "" {
		t.Errorf("unexpected results: %+v", report.Results)
	}

	// The people who follow an opponent read its matches in their own season.
	var list []Season
	if err := json.Unmarshal(call(t, NewListHandler(pool), "2", "", "").Body.Bytes(), &list); err != nil || len(list) != 1 || list[0].TeamID != "1" {
		t.Errorf("expected the season of the owner, got %+v, %v", list, err)
	}
	if code := call(t, NewReportHandler(pool), "3", answer.ID, "").Code; code != http.StatusNotFound {
		t.Errorf("another team must not read it, got %d", code)
	}
	if code := call(t, save, "3", answer.ID, january).Code; code != http.StatusNotFound {
		t.Errorf("another team must not change it, got %d", code)
	}
	if code := call(t, save, "1", answer.ID, `{"competition":"Cup","startsOn":"2026-01-01","endsOn":"2026-01-02"}`).Code; code != http.StatusNoContent {
		t.Errorf("expected the season to change, got %d", code)
	}

	call(t, NewDeleteHandler(pool), "3", answer.ID, "")
	call(t, NewDeleteHandler(pool), "1", answer.ID, "")
	var seasons, demos int
	if err := pool.QueryRow(ctx, "SELECT (SELECT count(*) FROM seasons), (SELECT count(*) FROM demos)").Scan(&seasons, &demos); err != nil || seasons != 0 || demos != 5 {
		t.Errorf("expected the season gone and its matches kept, got %d and %d, %v", seasons, demos, err)
	}
}

func TestTeamDemos(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, seed+`
		INSERT INTO seasons (id, team_id, competition, starts_on, ends_on) VALUES (7, 1, 'Cup', '2026-01-01', '2026-02-28');
		INSERT INTO demo_seasons (demo_id, season_id) VALUES (3, 7), (4, 7);`); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name, arguments, want string
	}{
		{"every match", "'', NULL, NULL, NULL, 0", "{1,2,3,4}"},
		{"a season", "'', 7, NULL, NULL, 0", "{3,4}"},
		{"a map", "'de_nuke', NULL, NULL, NULL, 0", "{1,2}"},
		{"dates", "'', NULL, '2026-01-15', '2026-02-01', 0", "{2,3}"},
		{"the last two", "'', NULL, NULL, NULL, 2", "{2,4}"},
		{"the last one of a map", "'de_nuke', NULL, NULL, NULL, 1", "{2}"},
	} {
		var got string
		err := pool.QueryRow(
			ctx, "SELECT coalesce(array_agg(demo_id ORDER BY demo_id), '{}')::text FROM team_demos(1, NULL, $1, "+test.arguments+")", demofilter.All().Types,
		).Scan(&got)
		if err != nil || got != test.want {
			t.Errorf("%s: got %s, want %s, %v", test.name, got, test.want, err)
		}
	}
}

func TestFileSentForASeason(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, seed+`
		INSERT INTO seasons (id, team_id, competition, starts_on, ends_on) VALUES (7, 1, 'Cup', '2026-01-01', '2026-02-28');
		INSERT INTO demo_uploads (s3_bucket, s3_key, file_name, team_id, season_id) VALUES ('b', '1', 'a.dem', 1, 7);
		UPDATE demo_uploads SET demo_id = 1;`); err != nil {
		t.Fatal(err)
	}
	count := func() (filed int) {
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM demo_seasons WHERE demo_id = 1 AND season_id = 7").Scan(&filed); err != nil {
			t.Fatal(err)
		}
		return filed
	}
	if count() != 1 {
		t.Fatal("expected the demo in the season")
	}
	// Taken out by hand, then processed again.
	if _, err := pool.Exec(ctx, "DELETE FROM demo_seasons; UPDATE demo_uploads SET demo_id = 1, status = 'processed'"); err != nil {
		t.Fatal(err)
	}
	if count() != 0 {
		t.Error("expected the demo to stay out of the season")
	}
}
