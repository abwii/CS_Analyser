package habits

import (
	"context"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

func verdictKinds(verdicts []Verdict) map[RuleID]Kind {
	kinds := map[RuleID]Kind{}
	for _, verdict := range verdicts {
		kinds[verdict.Rule] = verdict.Kind
	}
	return kinds
}

func TestEvaluateThresholds(t *testing.T) {
	average := Sample{
		Rounds: 20, KAST: 70, DPR: 0.7, ADR: 75,
		Deaths: 14, TradedDeaths: 4, OpeningKills: 2, OpeningDeaths: 2,
		SetupRounds: 10, RepeatedSetups: 5,
	}
	with := func(change func(*Sample)) Sample {
		sample := average
		change(&sample)
		return sample
	}

	cases := []struct {
		name   string
		sample Sample
		rule   RuleID
		want   Kind
	}{
		{"high kast", with(func(s *Sample) { s.KAST = 80 }), RuleKAST, Good},
		{"kast on the threshold", with(func(s *Sample) { s.KAST = 76 }), RuleKAST, Good},
		{"low kast", with(func(s *Sample) { s.KAST = 50 }), RuleKAST, Bad},
		{"few deaths", with(func(s *Sample) { s.DPR = 0.4 }), RuleSurvival, Good},
		{"many deaths", with(func(s *Sample) { s.DPR = 0.9 }), RuleSurvival, Bad},
		{"high damage", with(func(s *Sample) { s.ADR = 100 }), RuleDamage, Good},
		{"low damage", with(func(s *Sample) { s.ADR = 40 }), RuleDamage, Bad},
		{"traded", with(func(s *Sample) { s.TradedDeaths = 8 }), RuleTrades, Good},
		{"isolated", with(func(s *Sample) { s.TradedDeaths = 1 }), RuleTrades, Bad},
		{"wins openings", with(func(s *Sample) { s.OpeningKills = 6 }), RuleOpenings, Good},
		{"loses openings", with(func(s *Sample) { s.OpeningDeaths = 6 }), RuleOpenings, Bad},
		{"varied setups", with(func(s *Sample) { s.RepeatedSetups = 2 }), RuleSetups, Good},
		{"predictable setups", with(func(s *Sample) { s.RepeatedSetups = 9 }), RuleSetups, Bad},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			kinds := verdictKinds(Evaluate(tc.sample))
			if len(kinds) != 1 || kinds[tc.rule] != tc.want {
				t.Fatalf("expected only %s=%s, got %v", tc.rule, tc.want, kinds)
			}
		})
	}

	if verdicts := Evaluate(average); len(verdicts) != 0 {
		t.Fatalf("expected no verdict for average numbers, got %+v", verdicts)
	}
}

func TestEvaluateSkipsSmallSamples(t *testing.T) {
	tooSmall := Sample{Rounds: 5, KAST: 100, ADR: 200, Deaths: 3, OpeningKills: 3, SetupRounds: 4, RepeatedSetups: 4}
	if verdicts := Evaluate(tooSmall); len(verdicts) != 0 {
		t.Fatalf("expected no verdict, got %+v", verdicts)
	}
}

func TestSampleAddWeighsByRounds(t *testing.T) {
	sum := Sample{Matches: 1, Rounds: 30, KAST: 80}.add(Sample{Matches: 1, Rounds: 10, KAST: 40})
	if sum.KAST != 70 || sum.Matches != 2 || sum.Rounds != 40 {
		t.Fatalf("unexpected sum: %+v", sum)
	}
}

func TestLoadHabits(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}

	exec(`INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name, played_at) VALUES
		(1, 'b', 'old', 13, 7, '[]', '[]', 'de_nuke', now() - interval '1 day'),
		(2, 'b', 'new', 13, 7, '[]', '[]', 'de_mirage', now())`)
	// The older demo was parsed before the habit counters existed.
	exec("INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr) VALUES (1, 7, 0.7, 0.7, 70, 1, 75)")
	exec(`INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr, rounds, deaths, traded_deaths, opening_kills, opening_deaths)
		VALUES (2, 7, 0.7, 0.7, 70, 1, 75, 20, 14, 1, 5, 1)`)
	// 10 CT rounds: always on the same site 20 seconds in, but somewhere else
	// before and after that.
	exec(`INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z, round_seconds, callout)
		SELECT 2, 7, round, round * 10000 + seconds * 64, 'defense', 0, 0, 0, seconds,
			CASE WHEN seconds = 20 THEN 'BombsiteA' ELSE 'Area' || round END
		FROM generate_series(1, 10) round, generate_series(0, 40, 2) seconds`)

	result, err := loadHabits(ctx, pool, 7, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Matches) != 2 || result.Matches[0].MapName != "de_mirage" {
		t.Fatalf("expected the latest match first, got %+v", result.Matches)
	}
	if len(result.Report) == 0 {
		t.Fatal("expected a report")
	}
	want := map[RuleID]Kind{RuleTrades: Bad, RuleOpenings: Good, RuleSetups: Bad}
	got := verdictKinds(result.Matches[0].Verdicts)
	if len(got) != len(want) {
		t.Fatalf("expected %v, got %v", want, got)
	}
	for id, kind := range want {
		if got[id] != kind {
			t.Fatalf("expected %v, got %v", want, got)
		}
	}
	if len(result.Matches[1].Verdicts) != 0 {
		t.Fatalf("expected no verdict without counters, got %+v", result.Matches[1].Verdicts)
	}
}
