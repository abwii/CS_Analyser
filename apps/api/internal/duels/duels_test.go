package duels

import (
	"slices"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

func fighter(id int64, side string, x float64, callout string) matchdata.Fighter {
	return matchdata.Fighter{SteamID: id, Side: side, At: &matchdata.Point{X: x}, Callout: callout}
}

func kill(seconds float64, attacker, victim matchdata.Fighter) matchdata.Kill {
	return matchdata.Kill{Seconds: seconds, Weapon: "ak47", Attacker: &attacker, Victim: victim}
}

func TestListSeesDuelsFromTheTeam(t *testing.T) {
	own, enemy := fighter(1, matchdata.T, 10, "Middle"), fighter(2, matchdata.CT, 90, "BombsiteA")
	mate := fighter(3, matchdata.T, 20, "Middle")
	lost := enemy
	lost.At = nil
	data := matchdata.Dataset{Rounds: []*matchdata.Round{
		{Side: matchdata.T, Duration: 60, Kills: []matchdata.Kill{
			kill(5, mate, own), // a teammate opens nothing
			kill(12, enemy, own),
			kill(20, mate, enemy),
			kill(70, enemy, mate), // after the end of the round
		}},
		{Side: matchdata.T, Duration: 60, Kills: []matchdata.Kill{
			kill(8, lost, own), // nobody knows from where
			kill(9, own, enemy),
			{Seconds: 10, Victim: own}, // the bomb
		}},
	}}

	duels := List(data)
	if len(duels) != 3 {
		t.Fatalf("unexpected duels: %+v", duels)
	}
	if first := duels[0]; first.Won || !first.First || first.Player != "1" || first.Enemy != "2" || first.Callout != "Middle" || first.At.X != 10 || first.EnemyAt.X != 90 {
		t.Errorf("a death is seen from the enemy: %+v", first)
	}
	if second := duels[1]; !second.Won || second.First || second.Player != "3" || second.EnemyAt.X != 90 {
		t.Errorf("unexpected kill: %+v", second)
	}
	if third := duels[2]; third.Round != 1 || third.First {
		t.Errorf("the second duel of a round opens it: %+v", third)
	}
}

func TestPostsAreHeldWithTheAWP(t *testing.T) {
	track := func(callout string, x float64) []matchdata.Sample {
		samples := []matchdata.Sample{}
		add := func(seconds, x float64, callout string) {
			samples = append(samples, matchdata.Sample{Seconds: seconds, Point: matchdata.Point{X: x}, Callout: callout})
		}
		add(0, 0, "CTSpawn")
		add(2, 0, "CTSpawn")
		add(4, 0, "CTSpawn")
		add(6, 500, "Connector") // only passing
		add(8, x, callout)
		add(10, x+50, callout)
		add(12, x, callout)
		return samples
	}
	data := matchdata.Dataset{}
	add := func(weapon, callout string, x float64) {
		data.Rounds = append(data.Rounds, &matchdata.Round{
			Side:    matchdata.CT,
			Players: []matchdata.Player{{SteamID: 1, Side: matchdata.CT, PrimaryWeapon: weapon}, {SteamID: 9, Side: matchdata.T, PrimaryWeapon: "AWP"}},
			Tracks:  map[int64][]matchdata.Sample{1: track(callout, x), 9: track("Banana", x)},
		})
	}
	add("AWP", "Window", 1000)
	add("AK-47", "Window", 1000)
	add("AWP", "Window", 1010)
	add("AWP", "Window", 1400)
	add("AWP", "Ladder", 2000)
	add("AWP", "Ladder", 2000)

	posts := Posts(data)
	if len(posts) != 2 || posts[0].Callout != "Window" || posts[1].Callout != "Ladder" {
		t.Fatalf("unexpected posts: %+v", posts)
	}
	window := posts[0]
	if !slices.Equal(window.Held.Rounds, []int{0, 2, 3}) || window.Held.Of != 5 || window.Held.Percent == nil || *window.Held.Percent != 60 {
		t.Errorf("unexpected share: %+v", window.Held)
	}
	if window.At.X != 1010 || window.Seconds != 8 || window.Player != "1" {
		t.Errorf("unexpected place: %+v", window)
	}
}
