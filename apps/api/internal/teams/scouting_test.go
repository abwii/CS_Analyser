package teams

import (
	"context"
	"errors"
	"math"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

var testMapPool = []string{"de_ancient", "de_mirage", "de_nuke"}

func fixedMaps(context.Context) ([]string, error) { return testMapPool, nil }

func TestScoutMapsRanksAndSumsToOneHundred(t *testing.T) {
	maps, total := scoutMaps([]MapRecord{
		{MapName: "de_nuke", Record: Record{Matches: 6, Wins: 5, Losses: 1}},
		{MapName: "de_mirage", Record: Record{Matches: 2, Losses: 2}},
		{MapName: "de_train", Record: Record{Matches: 9, Wins: 9}},
	}, testMapPool)

	if total != 8 {
		t.Fatalf("expected maps out of the pool to be ignored, got %d matches", total)
	}
	want := []struct {
		name     string
		tendency Tendency
	}{{"de_nuke", Preferred}, {"de_mirage", Neutral}, {"de_ancient", Avoided}}
	sum := 0.0
	for i, m := range maps {
		sum += m.PickProbability
		if m.MapName != want[i].name || m.Tendency != want[i].tendency {
			t.Errorf("position %d: expected %+v, got %s %s", i, want[i], m.MapName, m.Tendency)
		}
	}
	if math.Abs(sum-100) > 1e-9 {
		t.Fatalf("expected probabilities to add up to 100, got %v", sum)
	}
}

func TestScoutMapsWithoutMatches(t *testing.T) {
	maps, total := scoutMaps(nil, testMapPool)
	if total != 0 || len(maps) != 3 {
		t.Fatalf("unexpected result: %+v", maps)
	}
	for _, m := range maps {
		if m.Tendency != Unknown || math.Abs(m.PickProbability-100.0/3) > 1e-9 {
			t.Fatalf("expected an even, unknown split, got %+v", m)
		}
	}
	if empty, _ := scoutMaps(nil, nil); len(empty) != 0 {
		t.Fatalf("expected no map, got %+v", empty)
	}
}

func TestLoadScouting(t *testing.T) {
	pool := testdb.New(t)
	team := insertTeam(t, pool, "Opponent", 1, 2, 3)
	for range 5 {
		insertDemo(t, pool, "de_nuke", 13, 7, 80, []int64{1, 2, 3}, []int64{6, 7, 8})
	}

	scouting, err := loadScouting(context.Background(), pool, fixedMaps, team, demoFilter{Filter: demofilter.Filter{Types: allTypes}})
	if err != nil {
		t.Fatal(err)
	}
	if !scouting.Reliable || scouting.Matches != 5 || len(scouting.Players) != 3 {
		t.Fatalf("unexpected scouting: %+v", scouting)
	}
	if top := scouting.Maps[0]; top.MapName != "de_nuke" || top.Wins != 5 || top.Tendency != Preferred {
		t.Fatalf("expected de_nuke to be preferred, got %+v", top)
	}

	if _, err := loadScouting(context.Background(), pool, fixedMaps, team+1, demoFilter{Filter: demofilter.Filter{Types: allTypes}}); !errors.Is(err, errTeamNotFound) {
		t.Fatalf("expected errTeamNotFound, got %v", err)
	}
}
