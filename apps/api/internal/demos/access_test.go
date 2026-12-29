package demos

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/service/s3"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
	"github.com/wbach/cs-analyser/apps/api/internal/upload"
)

type countingStorage struct{ deleted int }

func (s *countingStorage) DeleteObject(context.Context, *s3.DeleteObjectInput, ...func(*s3.Options)) (*s3.DeleteObjectOutput, error) {
	s.deleted++
	return &s3.DeleteObjectOutput{}, nil
}

func TestTeamsOnlySeeTheirDemos(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	shared, private := insertDemo(t, pool, "shared"), insertDemo(t, pool, "private")
	us, them := insertTeam(t, pool, "Us", 1), insertTeam(t, pool, "Them", 2, 3, 4)
	if _, err := pool.Exec(ctx, "UPDATE team_members SET role = 'captain' WHERE steamid IN (1, 2)"); err != nil {
		t.Fatal(err)
	}
	coach, rival := access.Viewer{SteamID: 1}, access.Viewer{SteamID: 2}
	admin := access.Viewer{Admin: true}

	share := func(viewer access.Viewer, demoID string, teams ...string) int {
		body := `{"playedAt":"2026-01-01T00:00:00Z","matchType":"official","sharedWith":["` + strings.Join(teams, `","`) + `"]}`
		req := httptest.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		req.SetPathValue("id", demoID)
		response := httptest.NewRecorder()
		NewUpdateDetailsHandler(pool)(response, req.WithContext(access.WithViewer(ctx, viewer)))
		return response.Code
	}
	if code := share(coach, private, us); code != http.StatusForbidden {
		t.Fatalf("a captain must not open a demo to their own team, got %d", code)
	}
	if code := share(admin, shared, us, them); code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", code)
	}
	if code := share(admin, private, them); code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", code)
	}

	list := func(viewer access.Viewer) PaginatedDemos {
		page, err := loadDemos(ctx, pool, viewer, 1, 20)
		if err != nil {
			t.Fatal(err)
		}
		return page
	}
	seen := list(coach)
	if seen.Total != 1 || len(seen.Demos) != 1 || seen.Demos[0].ID != shared {
		t.Fatalf("expected only the shared demo, got %+v", seen)
	}
	if got := seen.Demos[0]; strings.Join(got.SharedWith, ",") != us || !got.CanManage || len(got.T.Teams) != 0 {
		t.Fatalf("the other team must stay unknown, got %+v", got)
	}
	if got := list(rival); got.Total != 2 {
		t.Fatalf("expected both demos, got %+v", got)
	}
	if got := list(admin); got.Total != 2 {
		t.Fatalf("expected both demos, got %+v", got)
	}

	storage := &countingStorage{}
	remove := func(viewer access.Viewer, demoID string) {
		req := httptest.NewRequest(http.MethodDelete, "/", nil)
		req.SetPathValue("id", demoID)
		response := httptest.NewRecorder()
		NewDeleteHandler(pool, storage)(response, req.WithContext(access.WithViewer(ctx, viewer)))
		if response.Code != http.StatusNoContent {
			t.Fatalf("expected 204, got %d: %s", response.Code, response.Body)
		}
	}
	remove(coach, shared)
	if storage.deleted != 0 || list(coach).Total != 0 || list(rival).Total != 2 {
		t.Fatal("a demo another team uses must only leave the team of the viewer")
	}
	remove(rival, shared)
	if storage.deleted != 1 || list(admin).Total != 1 {
		t.Fatal("the last team should delete the demo")
	}
}

func TestADemoSentForAnOpponentGoesToTheTeamThatFollowsIt(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, "INSERT INTO teams (id, name, owner_team_id) VALUES (1, 'Us', NULL), (2, 'Them', 1)"); err != nil {
		t.Fatal(err)
	}
	opponent := int64(2)
	if err := (upload.Store{Pool: pool}).Record(ctx, upload.Upload{Bucket: "b", Key: "k", MatchType: "official", TeamID: &opponent}); err != nil {
		t.Fatal(err)
	}
	var teamID int64
	if err := pool.QueryRow(ctx, "SELECT team_id FROM demo_uploads").Scan(&teamID); err != nil || teamID != 1 {
		t.Fatalf("expected team 1, got %d (%v)", teamID, err)
	}
}

func TestDemosGoInTheSeasonsOfTheirTeams(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	demo := insertDemo(t, pool, "k")
	us, them := insertTeam(t, pool, "Us", 1), insertTeam(t, pool, "Them", 2)
	if _, err := pool.Exec(ctx, "UPDATE team_members SET role = 'captain'"); err != nil {
		t.Fatal(err)
	}
	for id, team := range map[int]string{7: us, 8: them} {
		if _, err := pool.Exec(ctx, "INSERT INTO seasons (id, team_id, competition, starts_on, ends_on) VALUES ($1, $2::text::bigint, 'League', '2026-01-01', '2026-01-31')", id, team); err != nil {
			t.Fatal(err)
		}
	}
	file := func(viewer access.Viewer, seasons string) string {
		req := httptest.NewRequest(http.MethodPut, "/", strings.NewReader(`{"playedAt":"2026-01-01T00:00:00Z","matchType":"official"`+seasons+`}`))
		req.SetPathValue("id", demo)
		response := httptest.NewRecorder()
		NewUpdateDetailsHandler(pool)(response, req.WithContext(access.WithViewer(ctx, viewer)))
		if response.Code != http.StatusNoContent {
			t.Fatalf("expected 204, got %d %s", response.Code, response.Body)
		}
		var filed string
		if err := pool.QueryRow(ctx, "SELECT coalesce(string_agg(season_id::text, ',' ORDER BY season_id), '') FROM demo_seasons").Scan(&filed); err != nil {
			t.Fatal(err)
		}
		return filed
	}
	captain, rival := access.Viewer{SteamID: 1}, access.Viewer{SteamID: 2}
	if filed := file(captain, `,"seasonIds":["7","8"]`); filed != "7" {
		t.Errorf("a captain only files in their own seasons, got %q", filed)
	}
	if filed := file(rival, `,"seasonIds":["8"]`); filed != "7,8" {
		t.Errorf("each team keeps its own season, got %q", filed)
	}
	if filed := file(captain, ""); filed != "7,8" {
		t.Errorf("a missing list must change nothing, got %q", filed)
	}
	if filed := file(captain, `,"seasonIds":[]`); filed != "8" {
		t.Errorf("expected the season of the other team only, got %q", filed)
	}
}
