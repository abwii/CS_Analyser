package preparation

import (
	"math"
	"slices"

	"github.com/wbach/cs-analyser/apps/api/internal/teams"
	"github.com/wbach/cs-analyser/apps/api/internal/veto"
)

// MapPlan sets the two teams against each other on a map.
type MapPlan struct {
	MapName  string       `json:"mapName"`
	Own      teams.Record `json:"own"`
	Opponent teams.Record `json:"opponent"`
	// Edge is above 0 when the map suits the team more than its opponent, and
	// goes from -100 to 100.
	Edge int `json:"edge"`

	own, opponent float64
}

type VetoStep struct {
	Action veto.ActionType `json:"action"`
	// Ours tells a move to make from a move to expect.
	Ours    bool   `json:"ours"`
	MapName string `json:"mapName"`
}

type VetoPlan struct {
	Steps []VetoStep `json:"steps"`
	// Remaining is the map left at the end.
	Remaining string `json:"remaining"`
}

// comfort goes from 0 to 1: how often a team wins a map, lowered when it
// rarely plays it.
func comfort(record teams.Record) float64 {
	played := float64(record.Matches)
	won := float64(record.Wins) + float64(record.Draws)/2
	return (won + 1) / (played + 2) * (played + 1) / (played + 2)
}

// compareMaps rates the maps of the pool, best for the team first.
func compareMaps(pool []string, own, opponent []teams.MapRecord) []MapPlan {
	find := func(records []teams.MapRecord, name string) teams.Record {
		for _, record := range records {
			if record.MapName == name {
				return record.Record
			}
		}
		return teams.Record{}
	}
	maps := make([]MapPlan, 0, len(pool))
	for _, name := range pool {
		plan := MapPlan{MapName: name, Own: find(own, name), Opponent: find(opponent, name)}
		plan.own, plan.opponent = comfort(plan.Own), comfort(plan.Opponent)
		plan.Edge = int(math.Round((plan.own - plan.opponent) * 100))
		maps = append(maps, plan)
	}
	slices.SortStableFunc(maps, func(a, b MapPlan) int { return b.Edge - a.Edge })
	return maps
}

// planVeto plays the veto: the team drops the maps that suit it least against
// this opponent and picks the best ones, the opponent is expected to follow
// what it plays and wins.
func planVeto(steps []veto.Step, starts bool, maps []MapPlan) VetoPlan {
	left := slices.Clone(maps)
	plan := VetoPlan{Steps: []VetoStep{}}
	for _, step := range steps {
		ours := step.First == starts
		rate := func(m MapPlan) float64 { return m.opponent }
		if ours {
			rate = func(m MapPlan) float64 { return m.own - m.opponent }
		}
		chosen := 0
		for i := range left {
			if (step.Action == veto.ActionPick && rate(left[i]) > rate(left[chosen])) ||
				(step.Action == veto.ActionBan && rate(left[i]) < rate(left[chosen])) {
				chosen = i
			}
		}
		plan.Steps = append(plan.Steps, VetoStep{step.Action, ours, left[chosen].MapName})
		left = slices.Delete(left, chosen, chosen+1)
	}
	if len(left) == 1 {
		plan.Remaining = left[0].MapName
	}
	return plan
}
