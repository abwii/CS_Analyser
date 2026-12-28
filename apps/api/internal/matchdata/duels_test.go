package matchdata

import "testing"

func fighter(steamID int64, side string, x float64) Fighter {
	return Fighter{SteamID: steamID, Side: side, At: &Point{X: x}}
}

func duel(seconds float64, attacker, victim Fighter) Kill {
	return Kill{Seconds: seconds, Attacker: &attacker, Victim: victim}
}

func TestTrade(t *testing.T) {
	death := duel(10, fighter(6, CT, 0), fighter(1, T, 0))
	cases := map[string]struct {
		answer Kill
		want   bool
	}{
		"teammate in time":     {duel(14, fighter(2, T, 0), fighter(6, CT, 0)), true},
		"too late":             {duel(15.5, fighter(2, T, 0), fighter(6, CT, 0)), false},
		"another opponent":     {duel(12, fighter(2, T, 0), fighter(7, CT, 0)), false},
		"earlier":              {duel(9, fighter(2, T, 0), fighter(6, CT, 0)), false},
		"killed by a teammate": {duel(12, fighter(7, CT, 0), fighter(6, CT, 0)), false},
		"grenade of the dead":  {duel(12, fighter(1, T, 0), fighter(6, CT, 0)), false},
	}
	for name, tc := range cases {
		round := Round{Kills: []Kill{death, tc.answer}}
		if _, traded := round.Trade(death); traded != tc.want {
			t.Errorf("%s: expected %v", name, tc.want)
		}
	}
	if _, traded := (&Round{}).Trade(Kill{Victim: fighter(1, T, 0)}); traded {
		t.Error("a fall cannot be traded")
	}
}

func TestClosestTeammateIsAliveAndKnown(t *testing.T) {
	death := duel(10, fighter(6, CT, 0), fighter(1, T, 0))
	round := Round{
		Players: []Player{{SteamID: 1, Side: T}, {SteamID: 2, Side: T}, {SteamID: 3, Side: T}, {SteamID: 4, Side: T}, {SteamID: 6, Side: CT}},
		Kills:   []Kill{duel(5, fighter(6, CT, 0), fighter(2, T, 0)), death},
		Tracks: map[int64][]Sample{
			2: {{Seconds: 10, Point: Point{X: 10}}},
			3: {{Seconds: 8, Point: Point{X: 900}}, {Seconds: 10, Point: Point{X: 300}}},
			4: {{Seconds: 2, Point: Point{X: 20}}},
			6: {{Seconds: 10, Point: Point{X: 5}}},
		},
	}
	if teammate, distance, ok := round.ClosestTeammate(death); !ok || teammate != 3 || distance != 300 {
		t.Fatalf("got %d at %f (%v)", teammate, distance, ok)
	}
	if alive := round.Alive(T, 10); alive != 2 {
		t.Fatalf("expected 2 players alive, got %d", alive)
	}
}
