package dossier

import (
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

func seconds(value float64) *float64 { return &value }

func roster(own string) []matchdata.Player {
	enemy := matchdata.CT
	if own == matchdata.CT {
		enemy = matchdata.T
	}
	return []matchdata.Player{
		{SteamID: 1, Side: own, PrimaryWeapon: "AWP"}, {SteamID: 2, Side: own},
		{SteamID: 6, Side: enemy}, {SteamID: 7, Side: enemy},
	}
}

func track(samples ...matchdata.Sample) []matchdata.Sample { return samples }

func at(seconds float64, callout string) matchdata.Sample {
	return matchdata.Sample{Seconds: seconds, Callout: callout}
}

// tRound is an attack on A that enters at 50 seconds and plants at 60, after a
// smoke on CT at 8 seconds.
func tRound(number int) *matchdata.Round {
	return &matchdata.Round{
		DemoID: 1, Number: number, Side: matchdata.T, Buy: matchdata.Full, Won: true, Duration: 100, Site: "A", Planted: seconds(60),
		Players: roster(matchdata.T),
		Tracks: map[int64][]matchdata.Sample{
			1: track(at(20, "LongA"), at(50, "BombsiteA")),
			2: track(at(20, "LongA"), at(50.5, "BombsiteA")),
		},
		Grenades: []matchdata.Grenade{{
			Kind: "smoke", SteamID: 2, Side: matchdata.T,
			Thrown: &matchdata.Sample{Seconds: 8 + float64(number)/10, Callout: "TSpawn"},
			Landed: &matchdata.Sample{Seconds: 11, Callout: "CTSpawn"},
		}},
		Kills: []matchdata.Kill{
			{Seconds: 40, Attacker: &matchdata.Fighter{SteamID: 6, Side: matchdata.CT}, Victim: matchdata.Fighter{SteamID: 2, Side: matchdata.T}},
			{Seconds: 45, Attacker: &matchdata.Fighter{SteamID: 1, Side: matchdata.T}, Victim: matchdata.Fighter{SteamID: 6, Side: matchdata.CT}},
		},
	}
}

func ctRound(number int, buy string) *matchdata.Round {
	return &matchdata.Round{
		DemoID: 2, Number: number, Side: matchdata.CT, Buy: buy, Duration: 100, Site: "B", Planted: seconds(60),
		Players: roster(matchdata.CT),
		Tracks: map[int64][]matchdata.Sample{
			1: track(at(16, "BombsiteB"), at(18, "BombsiteB")),
			2: track(at(16, "Connector"), at(58, "Connector"), at(62, "BombsiteB")),
			6: track(at(16, "TSpawn"), at(54, "BombsiteB")),
			7: track(at(16, "TSpawn"), at(54, "BombsiteB")),
		},
	}
}

func TestBuildSumsUpAMap(t *testing.T) {
	data := matchdata.Dataset{Names: map[int64]string{1: "one", 2: "two"}}
	for number := 1; number <= 5; number++ {
		data.Rounds = append(data.Rounds, tRound(number), ctRound(number, matchdata.Full))
	}
	data.Rounds = append(data.Rounds, ctRound(6, matchdata.Pistol))
	d := Build(data)

	if d.Matches != 2 || len(d.Rounds) != 11 || len(d.T) != 1 || len(d.CT) != 2 {
		t.Fatalf("unexpected dossier: %d matches, %d rounds, %d T buys, %d CT buys", d.Matches, len(d.Rounds), len(d.T), len(d.CT))
	}

	site := d.T[0].Sites[0]
	if site.Site != "A" || *site.Share.Percent != 100 || *site.Entry.Median != 50 || *site.Plant.Median != 60 {
		t.Errorf("unexpected attack: %+v", site)
	}
	for _, index := range site.Share.Rounds {
		if round := d.Rounds[index]; round.Side != matchdata.T || round.DemoID != "1" {
			t.Errorf("the figure leads to a round it does not come from: %+v", round)
		}
	}

	pistol := d.CT[0]
	if pistol.Buy != matchdata.Pistol || len(pistol.Rounds) != 1 || pistol.Won.Percent != nil || pistol.Zones[0].Share.Percent != nil {
		t.Errorf("a single pistol round must come without a percentage: %+v", pistol)
	}

	if len(d.Setups) != 2 || d.Setups[0].Zones[0].Zone != "BombsiteB" || len(d.Setups[0].Rounds) != 5 {
		t.Errorf("unexpected setups: %+v", d.Setups)
	}
	if len(d.Rotations) != 1 || d.Rotations[0].Site != "B" || len(d.Rotations[0].Helped.Rounds) != 6 || *d.Rotations[0].Delay.Median != 8 {
		t.Errorf("unexpected rotations: %+v", d.Rotations)
	}

	if len(d.Utility) != 1 {
		t.Fatalf("expected the smoke only, got %+v", d.Utility)
	}
	if smoke := d.Utility[0]; smoke.Zone != "CTSpawn" || smoke.From != "TSpawn" || len(smoke.Share.Rounds) != 5 ||
		smoke.Earliest != 8.1 || smoke.Latest != 8.5 || smoke.Players[0] != "two" {
		t.Errorf("unexpected habit: %+v", smoke)
	}

	one, two := d.Players[0], d.Players[1]
	if one.Name != "one" || *one.AWPT.Percent != 100 || one.AWPT.Of != 5 || one.AWPCT.Of != 6 {
		t.Errorf("unexpected AWP use: %+v", one)
	}
	if len(two.OpeningDeaths.Rounds) != 5 || len(one.OpeningKills.Rounds) != 0 {
		t.Errorf("the first death of the T rounds belongs to player two: %+v", two)
	}
	if len(one.LastAlive.Rounds) != 5 || one.ClutchesWon.Of != 5 || *one.ClutchesWon.Percent != 100 {
		t.Errorf("unexpected clutches: %+v", one)
	}
}

func TestGrenadesFarApartAreNotAHabit(t *testing.T) {
	data := matchdata.Dataset{}
	for number := 1; number <= 5; number++ {
		round := tRound(number)
		round.Grenades[0].Thrown.Seconds = float64(number) * 15
		data.Rounds = append(data.Rounds, round)
	}
	if habits := Build(data).Utility; len(habits) != 0 {
		t.Fatalf("expected no habit, got %+v", habits)
	}
}

func TestTimingOfFewRounds(t *testing.T) {
	if few := NewTiming([]int{0, 1, 2}, []float64{30, 50, 40}); few.Median == nil || *few.Median != 40 || few.Early != nil || few.Late != nil {
		t.Errorf("only the median of a small sample is given: %+v", few)
	}
	if none := NewTiming(nil, nil); none.Median != nil {
		t.Errorf("got %+v", none)
	}
}

func TestBuildWithoutRounds(t *testing.T) {
	if d := Build(matchdata.Dataset{}); d.Matches != 0 || d.Rounds == nil || d.Players == nil || d.Utility == nil || d.Setups == nil {
		t.Fatalf("expected empty lists, got %+v", d)
	}
}
