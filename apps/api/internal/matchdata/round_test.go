package matchdata

import "testing"

func TestAttackPrefersTheBombOverAnEarlierFake(t *testing.T) {
	planted := 70.0
	players := []Player{{SteamID: 1, Side: T}, {SteamID: 2, Side: T}, {SteamID: 3, Side: T}, {SteamID: 6, Side: CT}}
	on := func(seconds float64, callout string) Sample { return Sample{Seconds: seconds, Callout: callout} }
	tracks := map[int64][]Sample{
		1: {on(30, "BombsiteA"), on(60, "BombsiteB")},
		2: {on(30, "BombsiteA"), on(60, "BombsiteB")},
		3: {on(20, "BombsiteB")},
		6: {on(10, "BombsiteB")},
	}

	round := Round{Duration: 100, Players: players, Tracks: tracks, Site: "B", Planted: &planted}
	if attack := round.Attack(); attack == nil || *attack != (Attack{"B", 60}) {
		t.Fatalf("expected the site with the bomb, got %+v", attack)
	}
	round.Site, round.Planted = "", nil
	if attack := round.Attack(); attack == nil || *attack != (Attack{"A", 30}) {
		t.Fatalf("expected the first site several players reached, got %+v", attack)
	}
	round.Tracks = map[int64][]Sample{3: tracks[3], 6: tracks[6]}
	if attack := round.Attack(); attack != nil {
		t.Fatalf("a single player is no attack, got %+v", attack)
	}
}

func TestLastAliveNeedsAnOpponentLeft(t *testing.T) {
	round := Round{
		Duration: 100,
		Players:  []Player{{SteamID: 1, Side: T}, {SteamID: 2, Side: T}, {SteamID: 6, Side: CT}},
		Kills:    []Kill{{Seconds: 10, Victim: Fighter{SteamID: 2, Side: T}}},
	}
	if last := round.LastAlive(T); last == nil || *last != (LastAlive{1, 10, 1}) {
		t.Fatalf("unexpected last player: %+v", last)
	}
	if last := round.LastAlive(CT); last != nil {
		t.Fatalf("a player who started alone is no clutch, got %+v", last)
	}
	round.Kills = append([]Kill{{Seconds: 5, Victim: Fighter{SteamID: 6, Side: CT}}}, round.Kills...)
	if last := round.LastAlive(T); last != nil {
		t.Fatalf("expected no clutch against nobody, got %+v", last)
	}
	round.Kills = []Kill{{Seconds: 120, Victim: Fighter{SteamID: 2, Side: T}}}
	if last := round.LastAlive(T); last != nil {
		t.Fatalf("deaths after the round do not count, got %+v", last)
	}
}
