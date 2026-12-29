package habits

import (
	"context"
	"reflect"
	"slices"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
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

func TestEvaluateAllMarksWhatIsApproximate(t *testing.T) {
	// Enough rounds, three opening duels where it takes four, two deaths.
	verdicts := EvaluateAll(Sample{Rounds: 12, KAST: 90, ADR: 75, DPR: 0.7, Deaths: 2, OpeningKills: 3})
	if len(verdicts) != 2 {
		t.Fatalf("got %+v", verdicts)
	}
	if verdicts[0].Rule != RuleKAST || verdicts[0].Approximate {
		t.Errorf("sure verdicts come first: %+v", verdicts[0])
	}
	if verdicts[1].Rule != RuleOpenings || !verdicts[1].Approximate {
		t.Errorf("a small sample must be marked: %+v", verdicts[1])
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

	result, err := Load(ctx, pool, 7, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Matches) != 2 || result.Matches[0].MapName != "de_mirage" {
		t.Fatalf("expected the latest match first, got %+v", result.Matches)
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

func TestObserveUtilityAndBuys(t *testing.T) {
	const me = 1
	round := &matchdata.Round{Side: matchdata.T, Buy: matchdata.Full, Duration: 60, Tracks: map[int64][]matchdata.Sample{}}
	left := 500
	round.Players = []matchdata.Player{{SteamID: me, Side: matchdata.T, Equipment: 1200, UnusedUtility: &left, Aim: &matchdata.Aim{Bursts: 5, StillBursts: 2}}}
	for i := int64(2); i <= 5; i++ {
		round.Players = append(round.Players, matchdata.Player{SteamID: i, Side: matchdata.T, Equipment: 5000}, matchdata.Player{SteamID: 10 + i, Side: matchdata.CT})
	}
	thrown, landed := &matchdata.Sample{Seconds: 10}, &matchdata.Sample{Seconds: 12}
	round.Grenades = []matchdata.Grenade{
		{Kind: "flash", SteamID: me, Side: matchdata.T, Thrown: thrown, Landed: landed, Blinds: []matchdata.Blind{
			{SteamID: 12, Seconds: 3, Enemy: true}, {SteamID: 13, Seconds: 0.4, Enemy: true}, {SteamID: 2, Seconds: 2}, {SteamID: me, Seconds: 2},
		}},
		{Kind: "flash", SteamID: me, Side: matchdata.T, Thrown: thrown, Landed: landed},
		{Kind: "he", SteamID: me, Side: matchdata.T, Thrown: thrown, Landed: landed, Damage: 40},
		{Kind: "he", SteamID: 2, Side: matchdata.T, Thrown: thrown, Landed: landed, Damage: 90},
		// Fell from their hands when they died.
		{Kind: "molotov", SteamID: me, Side: matchdata.T, Landed: landed, Damage: 30},
	}
	round.Kills = []matchdata.Kill{
		{Seconds: 14, Attacker: &matchdata.Fighter{SteamID: 2, Side: matchdata.T}, Victim: matchdata.Fighter{SteamID: 12, Side: matchdata.CT}},
		{Seconds: 20, Attacker: &matchdata.Fighter{SteamID: 13, Side: matchdata.CT}, Victim: matchdata.Fighter{SteamID: me, Side: matchdata.T}},
	}

	var sample Sample
	sample.observe([]*matchdata.Round{round}, []int{7}, me)
	want := Sample{
		Flashes: 2, EnemiesBlinded: 1, TeammatesBlinded: 1, FlashKills: 1,
		UtilityRounds: 1, UtilityDamage: 40, UtilityDeaths: 1, UnusedUtility: 500, BuyRounds: 1, OddBuys: 1,
		Bursts: 5, StillBursts: 2,
	}
	found := sample.marks
	sample.marks = nil
	if !reflect.DeepEqual(sample, want) {
		t.Errorf("expected %+v, got %+v", want, sample)
	}
	for id, good := range map[RuleID]bool{
		RuleFlashes: true, RuleFlashKills: true, RuleTeamFlashes: false, RuleUtilityDamage: true, RuleUnusedUtility: false,
		RuleBuys: false, RuleKAST: false, RuleTrades: false, RuleSurvival: false, RuleDamage: false,
		RuleStopping: false,
	} {
		list := found[id].bad
		if good {
			list = found[id].good
		}
		if !slices.Equal(list, []int{7}) {
			t.Errorf("%s: expected round 7, got %+v", id, found[id])
		}
	}
}

func TestStoppingNeedsSeveralMatches(t *testing.T) {
	match := Sample{Bursts: 40, StillBursts: 20}
	if verdicts := Evaluate(match); len(verdicts) != 0 {
		t.Errorf("a single match does not tell: %+v", verdicts)
	}
	sum := match
	for range 3 {
		sum = sum.add(match)
	}
	if verdicts := Evaluate(sum); len(verdicts) != 1 || verdicts[0].Rule != RuleStopping || verdicts[0].Kind != Bad || verdicts[0].Value != 50 {
		t.Errorf("unexpected verdicts: %+v", verdicts)
	}
}

func TestVerdictsLeadToTheirRounds(t *testing.T) {
	sample := Sample{UtilityRounds: 20, UtilityDamage: 5}
	sample.mark(RuleUtilityDamage, false, 3)
	sum := sample.add(Sample{UtilityRounds: 10, marks: map[RuleID]marks{RuleUtilityDamage: {good: []int{8}, bad: []int{9}}}})
	verdicts := Evaluate(sum)
	if len(verdicts) != 1 || !slices.Equal(verdicts[0].Rounds, []int{3, 9}) {
		t.Errorf("unexpected verdicts: %+v", verdicts)
	}
	if !slices.Equal(sample.marks[RuleUtilityDamage].bad, []int{3}) {
		t.Error("adding a sample must not change it")
	}
}
