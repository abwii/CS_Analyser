// Package teamwork measures how a team plays together: advantages, trades,
// retakes, clutches and money rounds.
package teamwork

import (
	"slices"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

// isolatedDistance is how far, in game units, the closest teammate of someone
// who dies alone stands: about 25 metres.
const isolatedDistance = 1000

type ID string

const (
	Openings     ID = "openings"
	Advantage    ID = "advantage"
	Disadvantage ID = "disadvantage"
	Trades       ID = "trades"
	Support      ID = "support"
	RetakeA      ID = "retake_a"
	RetakeB      ID = "retake_b"
	AfterPlantA  ID = "after_plant_a"
	AfterPlantB  ID = "after_plant_b"
	ClutchA      ID = "clutch_a"
	ClutchB      ID = "clutch_b"
	ClutchNoBomb ID = "clutch_no_bomb"
	Pistols      ID = "pistols"
	Conversion   ID = "conversion"
	AgainstEcos  ID = "against_ecos"
	OwnEcos      ID = "own_ecos"
)

// usual is what teams get on average, in percent, measured on both teams of 11
// real matches. Measures are listed in this order.
var usual = []struct {
	id      ID
	percent int
}{
	{Openings, 50}, {Advantage, 70}, {Disadvantage, 30}, {Trades, 25}, {Support, 75},
	{AfterPlantA, 75}, {AfterPlantB, 75}, {RetakeA, 25}, {RetakeB, 25},
	{ClutchA, 15}, {ClutchB, 15}, {ClutchNoBomb, 15},
	{Pistols, 50}, {Conversion, 85}, {AgainstEcos, 90}, {OwnEcos, 10},
}

// Measure counts how often something went well, out of the times it could.
type Measure struct {
	ID    ID  `json:"id"`
	Count int `json:"count"`
	Of    int `json:"of"`
	// Good and Bad are the rounds where it went well or not, by position.
	Good []int `json:"good"`
	Bad  []int `json:"bad"`
	// Usual is what teams get on average, in percent.
	Usual int `json:"usual"`
	// Sure tells that the gap with it is too large to be luck.
	Sure bool `json:"sure"`
}

type measures map[ID]*Measure

func (m measures) add(id ID, good bool, round int) {
	measure := m[id]
	if measure == nil {
		measure = &Measure{ID: id, Good: []int{}, Bad: []int{}}
		m[id] = measure
	}
	measure.Of++
	list := &measure.Bad
	if good {
		measure.Count++
		list = &measure.Good
	}
	if !slices.Contains(*list, round) {
		*list = append(*list, round)
	}
}

// trading sums up how the deaths of the team are answered.
type trading struct {
	delays    []float64
	distances []float64
	traded    []int
	known     []int
}

func measureAll(rounds []*matchdata.Round) (measures, trading) {
	found, trades := measures{}, trading{}
	for i, round := range rounds {
		if opening := round.OpeningKill(); opening != nil {
			first := opening.Attacker.Side == round.Side
			found.add(Openings, first, i)
			// An answer right away puts both teams level again.
			own, enemies := round.Alive(round.Side, opening.Seconds), round.Alive(matchdata.Opponent(round.Side), opening.Seconds)
			if own == 5 && enemies == 4 {
				found.add(Advantage, round.Won, i)
			} else if own == 4 && enemies == 5 {
				found.add(Disadvantage, round.Won, i)
			}
		}
		for _, death := range round.Kills {
			if death.Victim.Side != round.Side || !death.IsDuel() || death.Seconds > round.Duration || round.Alive(round.Side, death.Seconds) == 0 {
				continue
			}
			delay, traded := round.Trade(death)
			found.add(Trades, traded, i)
			if traded {
				trades.delays, trades.traded = append(trades.delays, delay), append(trades.traded, i)
			}
			if _, distance, ok := round.ClosestTeammate(death); ok {
				found.add(Support, distance <= isolatedDistance, i)
				trades.distances, trades.known = append(trades.distances, distance), append(trades.known, i)
			}
		}

		planted := round.Planted != nil
		if planted {
			id := map[string]map[string]ID{
				matchdata.T:  {"A": AfterPlantA, "B": AfterPlantB},
				matchdata.CT: {"A": RetakeA, "B": RetakeB},
			}[round.Side][round.Site]
			if id != "" {
				found.add(id, round.Won, i)
			}
		}
		if last := round.LastAlive(round.Side); last != nil && last.Enemies >= 1 {
			id := ClutchNoBomb
			if planted {
				id = map[string]ID{"A": ClutchA, "B": ClutchB}[round.Site]
			}
			if id != "" {
				found.add(id, round.Won, i)
			}
		}

		switch {
		case round.Buy == matchdata.Pistol:
			found.add(Pistols, round.Won, i)
			if next := i + 1; round.Won && next < len(rounds) && rounds[next].DemoID == round.DemoID && rounds[next].Number == round.Number+1 {
				found.add(Conversion, rounds[next].Won, next)
			}
		case round.Buy == matchdata.Eco && round.EnemyBuy != matchdata.Eco:
			found.add(OwnEcos, round.Won, i)
		case round.EnemyBuy == matchdata.Eco && round.Buy != matchdata.Eco:
			found.add(AgainstEcos, round.Won, i)
		}
	}
	return found, trades
}
