// Package habits turns raw match stats into explicit verdicts about how a
// player plays. Every verdict comes from a fixed threshold declared in this
// file, so it can always be explained.
package habits

import "slices"

// Sample holds the raw numbers of one match, or the sum of several.
type Sample struct {
	Matches int
	// Rounds weighs the per-round metrics below when matches are added up.
	Rounds float64
	KAST   float64
	DPR    float64
	ADR    float64

	Deaths        int
	TradedDeaths  int
	OpeningKills  int
	OpeningDeaths int

	// SetupRounds counts the CT rounds with a known early position, and
	// RepeatedSetups those spent in the player's most frequent area.
	SetupRounds    int
	RepeatedSetups int

	// The counters below come from the rounds themselves, for demos that have
	// them.
	Flashes          int
	EnemiesBlinded   int
	TeammatesBlinded int
	// FlashKills counts the flashes after which a blind enemy was killed.
	FlashKills    int
	UtilityRounds int
	UtilityDamage int
	// UnusedUtility is the price of the grenades still held at each of the
	// UtilityDeaths.
	UtilityDeaths int
	UnusedUtility int
	// BuyRounds are full buys and ecos, and OddBuys those where the player did
	// not buy like the others.
	BuyRounds int
	OddBuys   int
	// Bursts are those with a rifle, and StillBursts those that start standing
	// still.
	Bursts      int
	StillBursts int

	marks map[RuleID]marks
}

// add merges two samples, averaging per-round metrics by rounds played.
func (s Sample) add(other Sample) Sample {
	rounds := s.Rounds + other.Rounds
	average := func(a, b float64) float64 {
		if rounds == 0 {
			return 0
		}
		return (a*s.Rounds + b*other.Rounds) / rounds
	}
	merged := map[RuleID]marks{}
	for _, sample := range []Sample{s, other} {
		for id, found := range sample.marks {
			merged[id] = marks{append(slices.Clone(merged[id].good), found.good...), append(slices.Clone(merged[id].bad), found.bad...)}
		}
	}
	return Sample{
		Matches:        s.Matches + other.Matches,
		Rounds:         rounds,
		KAST:           average(s.KAST, other.KAST),
		DPR:            average(s.DPR, other.DPR),
		ADR:            average(s.ADR, other.ADR),
		Deaths:         s.Deaths + other.Deaths,
		TradedDeaths:   s.TradedDeaths + other.TradedDeaths,
		OpeningKills:   s.OpeningKills + other.OpeningKills,
		OpeningDeaths:  s.OpeningDeaths + other.OpeningDeaths,
		SetupRounds:    s.SetupRounds + other.SetupRounds,
		RepeatedSetups: s.RepeatedSetups + other.RepeatedSetups,

		Flashes:          s.Flashes + other.Flashes,
		EnemiesBlinded:   s.EnemiesBlinded + other.EnemiesBlinded,
		TeammatesBlinded: s.TeammatesBlinded + other.TeammatesBlinded,
		FlashKills:       s.FlashKills + other.FlashKills,
		UtilityRounds:    s.UtilityRounds + other.UtilityRounds,
		UtilityDamage:    s.UtilityDamage + other.UtilityDamage,
		UtilityDeaths:    s.UtilityDeaths + other.UtilityDeaths,
		UnusedUtility:    s.UnusedUtility + other.UnusedUtility,
		BuyRounds:        s.BuyRounds + other.BuyRounds,
		OddBuys:          s.OddBuys + other.OddBuys,
		Bursts:           s.Bursts + other.Bursts,
		StillBursts:      s.StillBursts + other.StillBursts,

		marks: merged,
	}
}

type Kind string

const (
	Good Kind = "good"
	Bad  Kind = "bad"
)

type RuleID string

const (
	RuleKAST     RuleID = "kast"
	RuleSurvival RuleID = "survival"
	RuleDamage   RuleID = "damage"
	RuleTrades   RuleID = "trades"
	RuleOpenings RuleID = "openings"
	RuleSetups   RuleID = "setups"

	RuleFlashes       RuleID = "flashes"
	RuleFlashKills    RuleID = "flash_kills"
	RuleTeamFlashes   RuleID = "team_flashes"
	RuleUtilityDamage RuleID = "utility_damage"
	RuleUnusedUtility RuleID = "unused_utility"
	RuleBuys          RuleID = "buys"

	RuleStopping RuleID = "stopping"
)

// Verdict is a rule whose threshold was crossed. Values between the good and
// bad thresholds produce no verdict.
type Verdict struct {
	Rule      RuleID  `json:"rule"`
	Kind      Kind    `json:"kind"`
	Label     string  `json:"label"`
	Value     float64 `json:"value"`
	Threshold float64 `json:"threshold"`
	Unit      string  `json:"unit"`
	// Approximate says that it comes from less than what it takes to conclude.
	Approximate bool `json:"approximate"`
	// Rounds are those that explain the verdict, by position in the list of the
	// habits. Empty for demos that do not tell.
	Rounds []int `json:"rounds"`
}

type rule struct {
	id   RuleID
	unit string
	// goodLabel is empty when doing well is what everyone does.
	goodLabel string
	badLabel  string
	good, bad float64
	// min is the sample under which nothing is concluded, in what measure
	// returns after the value: rounds, deaths, duels or flashes.
	min     int
	measure func(Sample) (value float64, of int)
}

const (
	minRounds       = 10
	minDeaths       = 6
	minOpeningDuels = 4
	minSetupRounds  = 8
	minFlashes      = 8
	minBuyRounds    = 8
	// minBursts takes about five matches: over a single one, chance weighs as
	// much as the player.
	minBursts = 150
)

func perRound(value func(Sample) float64) func(Sample) (float64, int) {
	return func(s Sample) (float64, int) { return value(s), int(s.Rounds) }
}

func average(total, of int) (float64, int) {
	return float64(total) / float64(max(1, of)), of
}

func percentage(part, of int) (float64, int) {
	return float64(part) / float64(max(1, of)) * 100, of
}

var rules = []rule{
	{
		id: RuleKAST, unit: "%", good: 76, bad: 62, min: minRounds,
		goodLabel: "Contributes almost every round", badLabel: "Too many rounds without impact",
		measure: perRound(func(s Sample) float64 { return s.KAST }),
	},
	{
		id: RuleDamage, unit: "ADR", good: 85, bad: 60, min: minRounds,
		goodLabel: "High damage output", badLabel: "Low damage output",
		measure: perRound(func(s Sample) float64 { return s.ADR }),
	},
	{
		id: RuleSurvival, unit: "deaths per round", good: 0.58, bad: 0.8, min: minRounds,
		goodLabel: "Stays alive", badLabel: "Dies too often",
		measure: perRound(func(s Sample) float64 { return s.DPR }),
	},
	{
		id: RuleTrades, unit: "%", good: 30, bad: 10, min: minDeaths,
		goodLabel: "Deaths get traded", badLabel: "Dies isolated from teammates",
		measure: func(s Sample) (float64, int) { return percentage(s.TradedDeaths, s.Deaths) },
	},
	{
		id: RuleOpenings, unit: "%", good: 60, bad: 35, min: minOpeningDuels,
		goodLabel: "Wins opening duels", badLabel: "Loses opening duels",
		measure: func(s Sample) (float64, int) {
			return percentage(s.OpeningKills, s.OpeningKills+s.OpeningDeaths)
		},
	},
	{
		id: RuleSetups, unit: "%", good: 35, bad: 65, min: minSetupRounds,
		goodLabel: "Varies CT positions", badLabel: "Predictable CT position",
		measure: func(s Sample) (float64, int) { return percentage(s.RepeatedSetups, s.SetupRounds) },
	},
	// The thresholds below leave out about the middle two thirds of 110 players
	// measured on 11 real matches.
	{
		id: RuleFlashes, unit: "enemies blinded per flash", good: 0.95, bad: 0.45, min: minFlashes,
		goodLabel: "Flashes blind enemies", badLabel: "Flashes blind few enemies",
		measure: func(s Sample) (float64, int) { return average(s.EnemiesBlinded, s.Flashes) },
	},
	{
		id: RuleFlashKills, unit: "%", good: 15, bad: 2, min: minFlashes,
		goodLabel: "Flashes lead to kills", badLabel: "Nobody follows the flashes",
		measure: func(s Sample) (float64, int) { return percentage(s.FlashKills, s.Flashes) },
	},
	{
		id: RuleTeamFlashes, unit: "teammates blinded per flash", good: 0.1, bad: 0.45, min: minFlashes,
		goodLabel: "Flashes spare teammates", badLabel: "Blinds teammates",
		measure: func(s Sample) (float64, int) { return average(s.TeammatesBlinded, s.Flashes) },
	},
	{
		id: RuleUtilityDamage, unit: "utility damage per round", good: 7, bad: 1, min: minRounds,
		goodLabel: "Grenades hurt", badLabel: "Little grenade damage",
		measure: func(s Sample) (float64, int) { return average(s.UtilityDamage, s.UtilityRounds) },
	},
	{
		id: RuleUnusedUtility, unit: "$ of grenades left at death", good: 200, bad: 450, min: minDeaths,
		goodLabel: "Uses their grenades", badLabel: "Dies with their grenades",
		measure: func(s Sample) (float64, int) { return average(s.UnusedUtility, s.UtilityDeaths) },
	},
	{
		id: RuleBuys, unit: "%", good: -1, bad: 10, min: minBuyRounds,
		badLabel: "Buys out of step with the team",
		measure:  func(s Sample) (float64, int) { return percentage(s.OddBuys, s.BuyRounds) },
	},
	// The thresholds leave out about the middle two thirds of 47 players measured
	// on 5 real matches, once the part of chance is taken out.
	{
		id: RuleStopping, unit: "%", good: 74, bad: 58, min: minBursts,
		goodLabel: "Stops before shooting", badLabel: "Shoots while moving",
		measure: func(s Sample) (float64, int) { return percentage(s.StillBursts, s.Bursts) },
	},
}

func rounds(positions []int) []int {
	if positions == nil {
		return []int{}
	}
	return positions
}

// higherIsBetter is false for the rules whose good threshold is below the bad
// one.
func (r rule) higherIsBetter() bool { return r.good > r.bad }

// Value is what a rule measured, whether or not it makes a verdict.
type Value struct {
	Rule  RuleID  `json:"rule"`
	Value float64 `json:"value"`
	// Of is what it was measured on: rounds, deaths, duels or flashes.
	Of int `json:"of"`
}

// Values measures every rule the sample has something for.
func Values(sample Sample) []Value {
	values := []Value{}
	for _, r := range rules {
		if value, of := r.measure(sample); of > 0 {
			values = append(values, Value{r.id, value, of})
		}
	}
	return values
}

// RuleInfo tells how to read the values of a rule.
type RuleInfo struct {
	ID             RuleID
	Unit           string
	HigherIsBetter bool
	MinSample      int
}

// Rules lists every rule.
func Rules() []RuleInfo {
	infos := make([]RuleInfo, 0, len(rules))
	for _, r := range rules {
		infos = append(infos, RuleInfo{r.id, r.unit, r.higherIsBetter(), r.min})
	}
	return infos
}

// minApproximate is the sample under which not even an approximate verdict is
// given.
const minApproximate = 3

// EvaluateAll adds to the verdicts of a sample those it is too small to be sure
// of. They come last, marked as approximate.
func EvaluateAll(sample Sample) []Verdict {
	verdicts := Evaluate(sample)
	return append(verdicts, evaluate(sample, func(r rule, of int) bool {
		return of < r.min && of >= max(minApproximate, r.min/5)
	})...)
}

// Evaluate applies to a sample every rule that it is large enough for.
func Evaluate(sample Sample) []Verdict {
	return evaluate(sample, func(r rule, of int) bool { return of >= r.min })
}

func evaluate(sample Sample, applies func(r rule, of int) bool) []Verdict {
	verdicts := []Verdict{}
	for _, r := range rules {
		value, of := r.measure(sample)
		if !applies(r, of) {
			continue
		}
		higherIsBetter := r.higherIsBetter()
		switch {
		case value == r.good || (value > r.good) == higherIsBetter:
			verdicts = append(verdicts, Verdict{Rule: r.id, Kind: Good, Label: r.goodLabel, Value: value, Threshold: r.good, Unit: r.unit, Approximate: of < r.min, Rounds: rounds(sample.marks[r.id].good)})
		case value == r.bad || (value < r.bad) == higherIsBetter:
			verdicts = append(verdicts, Verdict{Rule: r.id, Kind: Bad, Label: r.badLabel, Value: value, Threshold: r.bad, Unit: r.unit, Approximate: of < r.min, Rounds: rounds(sample.marks[r.id].bad)})
		}
	}
	return verdicts
}
