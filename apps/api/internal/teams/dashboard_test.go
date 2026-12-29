package teams

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

var allTypes = []string{matchtype.Official, matchtype.Scrim, matchtype.Matchmaking}

// insertDemo stores a demo where tPlayers ended on the T side and ctPlayers
// on the CT side. Every player's ADR is adr plus their steamid.
func insertDemo(t *testing.T, pool *pgxpool.Pool, mapName string, tScore, ctScore int, adr float64, tPlayers, ctPlayers []int64) {
	t.Helper()
	ctx := context.Background()
	entries := []string{}
	for number, steamids := range map[int][]int64{2: tPlayers, 3: ctPlayers} {
		for _, id := range steamids {
			entries = append(entries, fmt.Sprintf(`{"steamid": %d, "name": "p%d", "team_number": %d}`, id, id, number))
		}
	}
	var demoID int64
	err := pool.QueryRow(
		ctx,
		`INSERT INTO demos (s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name)
		VALUES ('b', gen_random_uuid()::text, $1, $2, $3::jsonb, '[]', $4) RETURNING id`,
		tScore, ctScore, "["+strings.Join(entries, ",")+"]", mapName,
	).Scan(&demoID)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range append(append([]int64{}, tPlayers...), ctPlayers...) {
		if _, err := pool.Exec(
			ctx,
			"INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr) VALUES ($1, $2, 0.7, 0.6, 70, 1, $3)",
			demoID, id, adr+float64(id),
		); err != nil {
			t.Fatal(err)
		}
	}
}

func insertTeam(t *testing.T, pool *pgxpool.Pool, name string, members ...int64) int64 {
	t.Helper()
	ctx := context.Background()
	var id int64
	if err := pool.QueryRow(ctx, "INSERT INTO teams (name) VALUES ($1) RETURNING id", name).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "INSERT INTO team_members (team_id, steamid) SELECT $1, unnest($2::bigint[])", id, members); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestDashboardAggregatesOnlyTheTeamSide(t *testing.T) {
	pool := testdb.New(t)
	team := insertTeam(t, pool, "Team", 1, 2, 3)

	insertDemo(t, pool, "de_nuke", 13, 7, 80, []int64{1, 2, 3, 4}, []int64{6, 7, 8})
	insertDemo(t, pool, "de_nuke", 13, 5, 60, []int64{6, 7, 8}, []int64{1, 2, 3})
	insertDemo(t, pool, "de_dust2", 12, 12, 60, []int64{1, 2, 3}, []int64{6, 7, 8})
	insertDemo(t, pool, "de_mirage", 13, 0, 200, []int64{1, 6}, []int64{7, 8})

	dashboard, err := loadDashboard(context.Background(), pool, team, demoFilter{Filter: demofilter.Filter{Types: allTypes}})
	if err != nil {
		t.Fatal(err)
	}

	if want := (Record{Matches: 3, Wins: 1, Losses: 1, Draws: 1}); dashboard.Record != want {
		t.Fatalf("expected record %+v, got %+v", want, dashboard.Record)
	}
	if first := dashboard.Maps[0]; first.MapName != "de_nuke" || first.Matches != 2 {
		t.Fatalf("expected de_nuke first with 2 matches, got %+v", first)
	}
	if len(dashboard.Players) != 4 {
		t.Fatalf("expected 4 players, got %+v", dashboard.Players)
	}
	if last := dashboard.Players[3]; last.PlayerID != "4" || last.Member || last.Matches != 1 {
		t.Fatalf("expected the substitute last, got %+v", last)
	}
	// Player 3: ADR 83, 63 and 63, without the match played outside the team.
	if top := dashboard.Players[0]; top.PlayerID != "3" || !top.Member || int(top.Metrics.ADR*100) != 6966 {
		t.Fatalf("expected player 3 on top with an ADR of 69.66, got %+v", top)
	}
}

func TestDashboardWithoutDemos(t *testing.T) {
	pool := testdb.New(t)
	dashboard, err := loadDashboard(context.Background(), pool, insertTeam(t, pool, "Empty"), demoFilter{Filter: demofilter.Filter{Types: allTypes}})
	if err != nil {
		t.Fatal(err)
	}
	if dashboard.Averages != nil || dashboard.Record.Matches != 0 {
		t.Fatalf("expected an empty dashboard, got %+v", dashboard)
	}
}

func TestDashboardUnknownTeam(t *testing.T) {
	if _, err := loadDashboard(context.Background(), testdb.New(t), 42, demoFilter{Filter: demofilter.Filter{Types: allTypes}}); !errors.Is(err, errTeamNotFound) {
		t.Fatalf("expected errTeamNotFound, got %v", err)
	}
}

func TestAverageMetricsWeighsByMatches(t *testing.T) {
	average := averageMetrics([]PlayerLine{
		{Matches: 3, Metrics: Metrics{ADR: 100}},
		{Matches: 1, Metrics: Metrics{ADR: 60}},
	})
	if average.ADR != 90 {
		t.Fatalf("expected 90, got %v", average.ADR)
	}
}

func TestDashboardCanLeaveScrimsOut(t *testing.T) {
	pool := testdb.New(t)
	team := insertTeam(t, pool, "Team", 1, 2, 3)
	insertDemo(t, pool, "de_nuke", 13, 7, 80, []int64{1, 2, 3}, []int64{6, 7, 8})
	insertDemo(t, pool, "de_nuke", 2, 13, 20, []int64{1, 2, 3}, []int64{6, 7, 8})
	if _, err := pool.Exec(context.Background(), "UPDATE demos SET match_type = 'scrim' WHERE team_t_score = 2"); err != nil {
		t.Fatal(err)
	}

	for _, test := range []struct {
		types   []string
		matches int
		adr     float64
	}{{allTypes, 2, 52}, {[]string{matchtype.Official}, 1, 82}, {[]string{matchtype.Matchmaking}, 0, 0}} {
		dashboard, err := loadDashboard(context.Background(), pool, team, demoFilter{Filter: demofilter.Filter{Types: test.types}})
		if err != nil {
			t.Fatal(err)
		}
		if dashboard.Record.Matches != test.matches || (dashboard.Averages != nil && dashboard.Averages.ADR != test.adr) {
			t.Errorf("%v: unexpected dashboard %+v", test.types, dashboard)
		}
	}
}
