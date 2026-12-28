package opening

import (
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/signature"
)

var places = map[string]float64{"TSpawn": 5000, "Long": 1500, "BombsiteA": 0, "Middle": 5000, "Tunnel": 8500, "BombsiteB": 10000}

type stay struct {
	from float64
	zone string
}

// round builds a round of 60 seconds from where each player goes.
func round(side string, paths ...[]stay) *matchdata.Round {
	round := &matchdata.Round{Side: side, Duration: 60, Tracks: map[int64][]matchdata.Sample{}}
	for i, path := range paths {
		steamID := int64(i + 1)
		round.Players = append(round.Players, matchdata.Player{SteamID: steamID, Side: side})
		for second := 0.0; second < 60; second += 2 {
			zone := ""
			for _, step := range path {
				if second >= step.from {
					zone = step.zone
				}
			}
			round.Tracks[steamID] = append(round.Tracks[steamID], matchdata.Sample{Seconds: second, Callout: zone, Point: matchdata.Point{X: places[zone]}})
		}
	}
	return round
}

func path(steps ...stay) []stay { return steps }

func TestOpeningOfTheTSide(t *testing.T) {
	atlas := signature.NewAtlas([]*matchdata.Round{round(matchdata.T,
		path(stay{0, "TSpawn"}, stay{10, "Long"}, stay{20, "BombsiteA"}, stay{30, "Middle"}, stay{40, "Tunnel"}, stay{50, "BombsiteB"}))})
	long := path(stay{0, "TSpawn"}, stay{10, "Long"})
	tunnel := path(stay{0, "TSpawn"}, stay{10, "Tunnel"})
	middle := path(stay{0, "TSpawn"}, stay{10, "Middle"})
	longToA := path(stay{0, "TSpawn"}, stay{10, "Long"}, stay{40, "BombsiteA"})
	longToB := path(stay{0, "TSpawn"}, stay{10, "Long"}, stay{44, "BombsiteB"})

	for name, tc := range map[string]struct {
		round *matchdata.Round
		want  Opening
	}{
		"straight to A":  {round(matchdata.T, longToA, longToA, longToA, middle, tunnel), Opening{"a", "Long", "A", false}},
		"fake then B":    {round(matchdata.T, longToB, longToB, longToB, middle, tunnel), Opening{"a", "Long", "B", true}},
		"never attacked": {round(matchdata.T, long, long, middle, middle, tunnel), Opening{Spread, "Long", "", false}},
		"nothing known":  {round(matchdata.T, path(), path()), Opening{}},
	} {
		if got := Of(tc.round, atlas); got != tc.want {
			t.Errorf("%s: expected %+v, got %+v", name, tc.want, got)
		}
	}
}

func TestOpeningOfTheCTSide(t *testing.T) {
	a, middle, b := path(stay{0, "BombsiteA"}), path(stay{0, "Middle"}), path(stay{0, "BombsiteB"})
	defence := round(matchdata.CT, a, a, middle, b, b)
	atlas := signature.NewAtlas([]*matchdata.Round{defence})
	if got := Of(defence, atlas); got != (Opening{Start: "2-1-2"}) {
		t.Errorf("unexpected setup: %+v", got)
	}
	defence.Kills = []matchdata.Kill{{
		Seconds:  12,
		Attacker: &matchdata.Fighter{SteamID: 9, Side: matchdata.T, Callout: "TSpawn"},
		Victim:   matchdata.Fighter{SteamID: 3, Side: matchdata.CT, Callout: "Middle"},
	}}
	if got := Of(defence, atlas); got.Space != "Middle" {
		t.Errorf("the duel of the CT was in the middle: %+v", got)
	}
}
