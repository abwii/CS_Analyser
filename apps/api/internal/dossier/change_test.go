package dossier

import (
	"math/rand/v2"
	"testing"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

// history plays matches of 12 rounds as T. siteA gives how often each one goes
// to A, and every round has the same random smoke.
func history(random *rand.Rand, mapName string, matches int, siteA func(match int) float64) matchdata.Dataset {
	data := matchdata.Dataset{Names: map[int64]string{1: "one", 2: "two"}}
	for match := range matches {
		smoke := random.Float64()
		for number := 1; number <= 12; number++ {
			round := tRound(number)
			round.DemoID, round.MapName = int64(match+1), mapName
			round.PlayedAt = time.Date(2026, 1, 1+match, 20, 0, 0, 0, time.UTC)
			if random.Float64() >= siteA(match) {
				for steamID, samples := range round.Tracks {
					round.Tracks[steamID] = track(samples[0], at(samples[1].Seconds, "BombsiteB"))
				}
				round.Site = "B"
			}
			if random.Float64() > smoke {
				round.Grenades = nil
			}
			data.Rounds = append(data.Rounds, round)
		}
	}
	return data
}

func TestChangesTellsANewHabit(t *testing.T) {
	random := rand.New(rand.NewPCG(7, 7))
	changes := Changes(history(random, "de_nuke", 12, func(match int) float64 {
		if match < 7 {
			return 0.9
		}
		return 0.1
	}))
	if len(changes) != 1 || changes[0].BeforeMatches != 7 || changes[0].NowMatches != 5 || changes[0].Since.Day() != 8 {
		t.Fatalf("unexpected periods: %+v", changes)
	}
	found := map[string]Comparison{}
	for _, change := range changes[0].Changes {
		found[change.Topic+change.Site] = change
	}
	siteA, ok := found["siteA"]
	if !ok || *siteA.Expected.Percent < 75 || *siteA.Played.Percent > 25 || siteA.Expected.Of != 84 || siteA.Played.Of != 60 {
		t.Fatalf("expected fewer attacks on A, got %+v", changes[0].Changes)
	}
	for _, index := range siteA.Played.Rounds {
		if changes[0].Rounds[index].PlayedAt.Before(*changes[0].Since) {
			t.Errorf("round %d is not a recent one", index)
		}
	}
}

func TestChangesNeedsEnoughMatches(t *testing.T) {
	random := rand.New(rand.NewPCG(7, 7))
	changes := Changes(history(random, "de_nuke", MinChangeMatches-1, func(match int) float64 { return float64(match / 3) }))
	if len(changes) != 1 || changes[0].NowMatches != 0 || changes[0].BeforeMatches != 6 || len(changes[0].Changes) != 0 {
		t.Errorf("6 matches are too few to compare, got %+v", changes)
	}
}

// A team that picks a plan each day looks different from one week to the next
// without having changed.
func TestChangesSeldomBelievesLuck(t *testing.T) {
	random := rand.New(rand.NewPCG(3, 4))
	const teams = 120
	wrong := 0
	for range teams {
		plan := map[int]float64{}
		siteA := func(match int) float64 {
			if _, ok := plan[match]; !ok {
				plan[match] = random.Float64()
			}
			return plan[match]
		}
		data := history(random, "de_nuke", 8, siteA)
		clear(plan)
		data.Rounds = append(data.Rounds, history(random, "de_mirage", 12, siteA).Rounds...)
		for _, changes := range Changes(data) {
			if len(changes.Changes) > 0 {
				wrong++
				break
			}
		}
	}
	if wrong > teams/10 {
		t.Errorf("%d of %d teams that did not change were told they did", wrong, teams)
	}

}
