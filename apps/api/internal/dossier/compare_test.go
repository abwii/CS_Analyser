package dossier

import (
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

func TestCompareLooksForTheUsualGame(t *testing.T) {
	names := map[int64]string{1: "one", 2: "two"}
	before := matchdata.Dataset{Names: names}
	for number := 1; number <= 5; number++ {
		before.Rounds = append(before.Rounds, tRound(number), ctRound(number, matchdata.Full))
	}
	match := matchdata.Dataset{Names: names}
	for number := 1; number <= 2; number++ {
		match.Rounds = append(match.Rounds, tRound(number), ctRound(number, matchdata.Full))
	}
	match.Rounds[2].Grenades = nil

	report := Compare(before, match)
	topics := map[string][]Comparison{}
	for _, comparison := range report.Comparisons {
		topics[comparison.Topic] = append(topics[comparison.Topic], comparison)
	}
	if len(topics["site"]) != 2 || len(topics["site"][0].Played.Rounds) != 2 || topics["site"][0].Played.Percent != nil {
		t.Errorf("unexpected sites: %+v", topics["site"])
	}
	if len(topics["utility"]) != 1 || len(topics["utility"][0].Expected.Rounds) != 5 || len(topics["utility"][0].Played.Rounds) != 1 {
		t.Errorf("unexpected utility: %+v", topics["utility"])
	}
	if len(topics["setup"]) != 2 || topics["setup"][0].Zone != "BombsiteB" || len(topics["setup"][0].Played.Rounds) != 2 {
		t.Errorf("unexpected setups: %+v", topics["setup"])
	}

	if empty := Compare(matchdata.Dataset{}, match); len(empty.Comparisons) != 0 || len(empty.PlayedRounds) != 4 {
		t.Errorf("nothing is expected without earlier rounds, got %+v", empty)
	}
}
