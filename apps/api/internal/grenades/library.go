// Package grenades finds the grenades worth learning in the demos, and keeps
// those a team chose.
package grenades

import (
	"cmp"
	"slices"
	"strconv"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// sameSpot and sameImpact are how far apart, in game units, two throws can
	// start and land and still be the same grenade.
	sameSpot   = 48
	sameImpact = 130
	// sameTarget is how far apart two grenades can land and still cover the
	// same place.
	sameTarget  = 170
	maxExamples = 20
)

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

// Lineup is one way to throw a grenade.
type Lineup struct {
	Kind string `json:"kind"`
	matchdata.Throw
	From          Point  `json:"from"`
	FromCallout   string `json:"fromCallout"`
	Landed        Point  `json:"landed"`
	LandedCallout string `json:"landedCallout"`
}

// Thrown is a grenade of a demo.
type Thrown struct {
	Lineup
	DemoID   int64
	Number   int
	Round    int
	PlayedAt time.Time
	Side     string
	SteamID  int64
	Seconds  float64
}

// Found is a lineup with everyone who threw it.
type Found struct {
	// DemoID and Number are the throw the lineup is read from.
	DemoID string `json:"demoId"`
	Number int    `json:"number"`
	Lineup
	Count   int      `json:"count"`
	Players []Player `json:"players"`
	Side    string   `json:"side"`
	// Seconds is when it is usually thrown.
	Seconds float64 `json:"seconds"`
	// Examples are the latest rounds with it.
	Examples []Example `json:"examples"`
}

type Player struct {
	PlayerID string `json:"playerId"`
	Count    int    `json:"count"`
}

type Example struct {
	DemoID   string    `json:"demoId"`
	Round    int       `json:"round"`
	Side     string    `json:"side"`
	PlayedAt time.Time `json:"playedAt"`
	Seconds  float64   `json:"seconds"`
	PlayerID string    `json:"playerId"`
}

// Target is a place grenades of a kind land on, with the ways to reach it.
type Target struct {
	Kind    string  `json:"kind"`
	Callout string  `json:"callout"`
	At      Point   `json:"at"`
	Count   int     `json:"count"`
	Lineups []Found `json:"lineups"`
}

func near(a, b Point, reach float64) bool {
	return matchdata.Distance(matchdata.Point(a), matchdata.Point(b)) <= reach
}

// same tells whether two throws are the same grenade. Running or jumping
// changes where to stand for it, and so does the button.
func same(a, b Lineup) bool {
	return a.Kind == b.Kind && a.Style == b.Style && a.Strength == b.Strength && a.Crouched == b.Crouched &&
		near(a.From, b.From, sameSpot) && near(a.Landed, b.Landed, sameImpact)
}

// Group gathers the throws that make the same grenade, then the grenades that
// land on the same place. The most thrown come first.
func Group(throws []Thrown) []Target {
	ordered := slices.Clone(throws)
	// A lineup is read from a player who stood still, in the latest match.
	slices.SortStableFunc(ordered, func(a, b Thrown) int {
		if a.Steady != b.Steady {
			if a.Steady {
				return -1
			}
			return 1
		}
		return cmp.Or(b.PlayedAt.Compare(a.PlayedAt), cmp.Compare(b.DemoID, a.DemoID), cmp.Compare(a.Number, b.Number))
	})
	groups := [][]Thrown{}
	for _, thrown := range ordered {
		index := slices.IndexFunc(groups, func(group []Thrown) bool { return same(group[0].Lineup, thrown.Lineup) })
		if index < 0 {
			groups = append(groups, []Thrown{thrown})
			continue
		}
		groups[index] = append(groups[index], thrown)
	}
	slices.SortStableFunc(groups, func(a, b []Thrown) int { return cmp.Compare(len(b), len(a)) })

	targets := []Target{}
	for _, group := range groups {
		found := summarize(group)
		index := slices.IndexFunc(targets, func(target Target) bool {
			return target.Kind == found.Kind && near(target.At, found.Landed, sameTarget)
		})
		if index < 0 {
			targets = append(targets, Target{Kind: found.Kind, Callout: found.LandedCallout, At: found.Landed})
			index = len(targets) - 1
		}
		targets[index].Count += found.Count
		targets[index].Lineups = append(targets[index].Lineups, found)
	}
	slices.SortStableFunc(targets, func(a, b Target) int { return cmp.Compare(b.Count, a.Count) })
	return targets
}

func summarize(group []Thrown) Found {
	model := group[0]
	found := Found{
		DemoID: strconv.FormatInt(model.DemoID, 10), Number: model.Number, Lineup: model.Lineup, Side: model.Side,
		Count: len(group), Players: []Player{}, Examples: []Example{},
	}
	counts := map[int64]int{}
	seconds := make([]float64, 0, len(group))
	for _, thrown := range group {
		counts[thrown.SteamID]++
		seconds = append(seconds, thrown.Seconds)
	}
	for id, count := range counts {
		found.Players = append(found.Players, Player{strconv.FormatInt(id, 10), count})
	}
	slices.SortFunc(found.Players, func(a, b Player) int {
		return cmp.Or(cmp.Compare(b.Count, a.Count), cmp.Compare(a.PlayerID, b.PlayerID))
	})
	slices.Sort(seconds)
	found.Seconds = seconds[len(seconds)/2]

	latest := slices.Clone(group)
	slices.SortStableFunc(latest, func(a, b Thrown) int { return b.PlayedAt.Compare(a.PlayedAt) })
	for _, thrown := range latest[:min(len(latest), maxExamples)] {
		found.Examples = append(found.Examples, Example{
			DemoID: strconv.FormatInt(thrown.DemoID, 10), Round: thrown.Round, Side: thrown.Side, PlayedAt: thrown.PlayedAt,
			Seconds: thrown.Seconds, PlayerID: strconv.FormatInt(thrown.SteamID, 10),
		})
	}
	return found
}
