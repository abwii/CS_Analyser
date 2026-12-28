package teamwork

import (
	"cmp"
	"math"
	"slices"

	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// highlights is how many strengths and weaknesses stand out.
	highlights = 3
	// sureGap is the gap, in standard errors, that luck gives one time in ten.
	sureGap = 1.64
	// unitsPerMetre turns game units into metres.
	unitsPerMetre = 40
)

// Results are the rounds won on a map, or with a strat.
type Results struct {
	MapName string `json:"mapName"`
	// StratID and Name are empty for a map.
	StratID string        `json:"stratId"`
	Name    string        `json:"name"`
	Side    string        `json:"side"`
	Won     dossier.Share `json:"won"`
	// Rounds are those played.
	Rounds []int `json:"rounds"`
}

type Report struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Matches   int             `json:"matches"`
	MinSample int             `json:"minSample"`
	Rounds    []dossier.Round `json:"rounds"`
	Measures  []Measure       `json:"measures"`
	// Strengths and Weaknesses are the measures furthest from the usual ones,
	// the clearest first.
	Strengths  []ID `json:"strengths"`
	Weaknesses []ID `json:"weaknesses"`
	// TradeDelay is the time to answer a death, and Distance how far the closest
	// teammate was, in metres.
	TradeDelay dossier.Timing `json:"tradeDelay"`
	Distance   dossier.Timing `json:"distance"`
	Maps       []Results      `json:"maps"`
	Strats     []Results      `json:"strats"`
}

// Build measures a team over its rounds, in the order they were played. Strats
// gives the strat of the book of each round, empty when unknown.
func Build(data matchdata.Dataset, strats []string) Report {
	found, trades := measureAll(data.Rounds)
	for i := range trades.distances {
		trades.distances[i] /= unitsPerMetre
	}
	report := Report{
		Matches: data.Demos(), MinSample: dossier.MinSample, Rounds: dossier.References(data), Measures: []Measure{},
		TradeDelay: dossier.NewTiming(trades.traded, trades.delays), Distance: dossier.NewTiming(trades.known, trades.distances),
	}
	gaps := map[ID]float64{}
	for _, known := range usual {
		measure := found[known.id]
		if measure == nil {
			continue
		}
		measure.Usual = known.percent
		if measure.Of >= dossier.MinSample {
			gaps[known.id] = gap(*measure)
			measure.Sure = math.Abs(gaps[known.id]) >= sureGap
		}
		report.Measures = append(report.Measures, *measure)
	}
	report.Strengths = furthest(gaps, 1)
	report.Weaknesses = furthest(gaps, -1)
	report.Maps = results(data, func(i int) string { return data.Rounds[i].MapName })
	report.Strats = results(data, func(i int) string { return strats[i] })
	return report
}

// IDs lists every measure.
func IDs() []ID {
	ids := make([]ID, 0, len(usual))
	for _, known := range usual {
		ids = append(ids, known.id)
	}
	return ids
}

// Measures counts what a team did in some rounds, by measure.
func Measures(rounds []*matchdata.Round) map[ID]Measure {
	found, _ := measureAll(rounds)
	list := make(map[ID]Measure, len(found))
	for id, measure := range found {
		list[id] = *measure
	}
	return list
}

// gap is how far a measure is from the usual one, in standard errors: the same
// difference says more over many rounds.
func gap(measure Measure) float64 {
	expected := float64(measure.Usual) / 100
	return (float64(measure.Count)/float64(measure.Of) - expected) / math.Sqrt(expected*(1-expected)/float64(measure.Of))
}

func furthest(gaps map[ID]float64, sign float64) []ID {
	ids := []ID{}
	for id, value := range gaps {
		if value*sign > 0 {
			ids = append(ids, id)
		}
	}
	slices.SortFunc(ids, func(a, b ID) int {
		return cmp.Or(cmp.Compare(gaps[b]*sign, gaps[a]*sign), cmp.Compare(a, b))
	})
	return ids[:min(len(ids), highlights)]
}

// results counts the rounds won by side and by what keyOf returns.
func results(data matchdata.Dataset, keyOf func(int) string) []Results {
	type key struct{ of, mapName, side string }
	played, won := map[key][]int{}, map[key][]int{}
	keys := []key{}
	for i, round := range data.Rounds {
		of := keyOf(i)
		if of == "" {
			continue
		}
		k := key{of, round.MapName, round.Side}
		if played[k] == nil {
			keys = append(keys, k)
			won[k] = []int{}
		}
		played[k] = append(played[k], i)
		if round.Won {
			won[k] = append(won[k], i)
		}
	}
	slices.SortFunc(keys, func(a, b key) int {
		// T comes before CT.
		return cmp.Or(cmp.Compare(a.mapName, b.mapName), cmp.Compare(b.side, a.side), cmp.Compare(len(played[b]), len(played[a])), cmp.Compare(a.of, b.of))
	})
	list := make([]Results, 0, len(keys))
	for _, k := range keys {
		result := Results{MapName: k.mapName, Side: k.side, Won: dossier.NewShare(won[k], len(played[k])), Rounds: played[k]}
		if k.of != k.mapName {
			result.StratID = k.of
		}
		list = append(list, result)
	}
	return list
}
