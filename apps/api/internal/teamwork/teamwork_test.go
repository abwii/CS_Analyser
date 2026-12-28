package teamwork

import (
	"slices"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

// base is a full buy round won 5 against 5 without a kill. Players 1 to 5 are
// ours, 11 to 15 are not.
func base(number int, side string) *matchdata.Round {
	round := &matchdata.Round{
		DemoID: 1, Number: number, MapName: "de_nuke", Side: side, Buy: matchdata.Full, EnemyBuy: matchdata.Full, Won: true, Duration: 60,
		Tracks: map[int64][]matchdata.Sample{},
	}
	for i := int64(1); i <= 5; i++ {
		round.Players = append(round.Players, matchdata.Player{SteamID: i, Side: side}, matchdata.Player{SteamID: 10 + i, Side: matchdata.Opponent(side)})
		round.Tracks[i] = []matchdata.Sample{{Seconds: 10, Point: matchdata.Point{X: float64(i) * 100}}}
	}
	return round
}

func kill(round *matchdata.Round, seconds float64, attacker, victim int64) {
	side := func(id int64) string {
		if id > 10 {
			return matchdata.Opponent(round.Side)
		}
		return round.Side
	}
	round.Kills = append(round.Kills, matchdata.Kill{
		Seconds:  seconds,
		Attacker: &matchdata.Fighter{SteamID: attacker, Side: side(attacker)},
		Victim:   matchdata.Fighter{SteamID: victim, Side: side(victim), At: &matchdata.Point{}},
	})
}

func TestMeasures(t *testing.T) {
	planted := 30.0
	up := base(2, matchdata.T)
	kill(up, 10, 1, 11)
	down := base(3, matchdata.T)
	down.Won = false
	kill(down, 10, 11, 1)
	kill(down, 12, 2, 11)
	retake := base(14, matchdata.CT)
	retake.Planted, retake.Site = &planted, "B"
	clutch := base(4, matchdata.T)
	clutch.Planted, clutch.Site = &planted, "A"
	for i := int64(1); i <= 4; i++ {
		kill(clutch, 20+float64(i)*6, 11, i)
	}
	pistol, second := base(1, matchdata.T), base(2, matchdata.T)
	pistol.Buy, pistol.EnemyBuy = matchdata.Pistol, matchdata.Pistol
	second.EnemyBuy, second.Won = matchdata.Eco, false
	eco := base(6, matchdata.T)
	eco.Buy = matchdata.Eco

	for name, tc := range map[string]struct {
		rounds []*matchdata.Round
		want   map[ID][2]int
	}{
		"first kill":           {[]*matchdata.Round{up}, map[ID][2]int{Openings: {1, 1}, Advantage: {1, 1}}},
		"traded death":         {[]*matchdata.Round{down}, map[ID][2]int{Openings: {0, 1}, Disadvantage: {0, 1}, Trades: {1, 1}, Support: {1, 1}}},
		"retake":               {[]*matchdata.Round{retake}, map[ID][2]int{RetakeB: {1, 1}}},
		"clutch after a plant": {[]*matchdata.Round{clutch}, map[ID][2]int{AfterPlantA: {1, 1}, ClutchA: {1, 1}, Trades: {0, 4}}},
		"pistol wasted":        {[]*matchdata.Round{pistol, second}, map[ID][2]int{Pistols: {1, 1}, Conversion: {0, 1}, AgainstEcos: {0, 1}}},
		"eco won":              {[]*matchdata.Round{eco}, map[ID][2]int{OwnEcos: {1, 1}}},
	} {
		found, _ := measureAll(tc.rounds)
		for id, want := range tc.want {
			if got := found[id]; got == nil || got.Count != want[0] || got.Of != want[1] {
				t.Errorf("%s, %s: expected %v, got %+v", name, id, want, got)
			}
		}
	}
	if found, _ := measureAll([]*matchdata.Round{clutch}); len(found[Trades].Bad) != 1 {
		t.Errorf("a round is listed once: %+v", found[Trades])
	}
}

func TestReport(t *testing.T) {
	rounds, played := []*matchdata.Round{}, []string{}
	for i := range 12 {
		round := base(i+1, matchdata.T)
		// Always the first kill, and the round is lost anyway.
		round.Won = false
		kill(round, 10, 1, 11)
		rounds = append(rounds, round)
		played = append(played, map[bool]string{true: "7"}[i < 6])
	}
	report := Build(matchdata.Dataset{Rounds: rounds}, played)
	if !slices.Equal(report.Strengths, []ID{Openings}) || !slices.Equal(report.Weaknesses, []ID{Advantage}) {
		t.Errorf("unexpected highlights: %v and %v", report.Strengths, report.Weaknesses)
	}
	if first := report.Measures[0]; first.ID != Openings || !first.Sure || first.Usual != 50 || len(first.Good) != 12 {
		t.Errorf("unexpected measure: %+v", first)
	}
	if len(report.Maps) != 1 || *report.Maps[0].Won.Percent != 0 || report.Maps[0].StratID != "" {
		t.Errorf("unexpected maps: %+v", report.Maps)
	}
	if len(report.Strats) != 1 || report.Strats[0].StratID != "7" || report.Strats[0].Won.Of != 6 {
		t.Errorf("unexpected strats: %+v", report.Strats)
	}

	few := Build(matchdata.Dataset{Rounds: rounds[:4]}, played[:4])
	if len(few.Strengths)+len(few.Weaknesses) != 0 {
		t.Errorf("nothing can be said from 4 rounds: %+v", few)
	}
}
