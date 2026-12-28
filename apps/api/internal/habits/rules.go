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
	// measure returns false when the sample is too small to judge.
	measure func(Sample) (float64, bool)
}

const (
	minRounds       = 10
	minDeaths       = 6
	minOpeningDuels = 4
	minSetupRounds  = 8
	minFlashes      = 8
	minBuyRounds    = 8
)

func perRound(value func(Sample) float64) func(Sample) (float64, bool) {
	return func(s Sample) (float64, bool) { return value(s), s.Rounds >= minRounds }
}

func average(total, of, minOf int) (float64, bool) {
	if of < minOf {
		return 0, false
	}
	return float64(total) / float64(of), true
}

func percentage(part, total, minTotal int) (float64, bool) {
	if total < minTotal {
		return 0, false
	}
	return float64(part) / float64(total) * 100, true
}

var rules = []rule{
	{
		id: RuleKAST, unit: "%", good: 76, bad: 62,
		goodLabel: "Contributes almost every round", badLabel: "Too many rounds without impact",
		measure: perRound(func(s Sample) float64 { return s.KAST }),
	},
	{
		id: RuleDamage, unit: "ADR", good: 85, bad: 60,
		goodLabel: "High damage output", badLabel: "Low damage output",
		measure: perRound(func(s Sample) float64 { return s.ADR }),
	},
	{
		id: RuleSurvival, unit: "deaths per round", good: 0.58, bad: 0.8,
		goodLabel: "Stays alive", badLabel: "Dies too often",
		measure: perRound(func(s Sample) float64 { return s.DPR }),
	},
	{
		id: RuleTrades, unit: "%", good: 30, bad: 10,
		goodLabel: "Deaths get traded", badLabel: "Dies isolated from teammates",
		measure: func(s Sample) (float64, bool) { return percentage(s.TradedDeaths, s.Deaths, minDeaths) },
	},
	{
		id: RuleOpenings, unit: "%", good: 60, bad: 35,
		goodLabel: "Wins opening duels", badLabel: "Loses opening duels",
		measure: func(s Sample) (float64, bool) {
			return percentage(s.OpeningKills, s.OpeningKills+s.OpeningDeaths, minOpeningDuels)
		},
	},
	{
		id: RuleSetups, unit: "%", good: 35, bad: 65,
		goodLabel: "Varies CT positions", badLabel: "Predictable CT position",
		measure: func(s Sample) (float64, bool) { return percentage(s.RepeatedSetups, s.SetupRounds, minSetupRounds) },
	},
	// The thresholds below leave out about the middle two thirds of 110 players
	// measured on 11 real matches.
	{
		id: RuleFlashes, unit: "enemies blinded per flash", good: 0.7, bad: 0.15,
		goodLabel: "Flashes blind enemies", badLabel: "Flashes blind nobody",
		measure: func(s Sample) (float64, bool) { return average(s.EnemiesBlinded, s.Flashes, minFlashes) },
	},
	{
		id: RuleFlashKills, unit: "%", good: 15, bad: 2,
		goodLabel: "Flashes lead to kills", badLabel: "Nobody follows the flashes",
		measure: func(s Sample) (float64, bool) { return percentage(s.FlashKills, s.Flashes, minFlashes) },
	},
	{
		id: RuleTeamFlashes, unit: "teammates blinded per flash", good: 0, bad: 0.35,
		goodLabel: "Never blinds teammates", badLabel: "Blinds teammates",
		measure: func(s Sample) (float64, bool) { return average(s.TeammatesBlinded, s.Flashes, minFlashes) },
	},
	{
		id: RuleUtilityDamage, unit: "utility damage per round", good: 7, bad: 1,
		goodLabel: "Grenades hurt", badLabel: "Little grenade damage",
		measure: func(s Sample) (float64, bool) { return average(s.UtilityDamage, s.UtilityRounds, minRounds) },
	},
	{
		id: RuleUnusedUtility, unit: "$ of grenades left at death", good: 200, bad: 450,
		goodLabel: "Uses their grenades", badLabel: "Dies with their grenades",
		measure: func(s Sample) (float64, bool) { return average(s.UnusedUtility, s.UtilityDeaths, minDeaths) },
	},
	{
		id: RuleBuys, unit: "%", good: -1, bad: 10,
		badLabel: "Buys out of step with the team",
		measure:  func(s Sample) (float64, bool) { return percentage(s.OddBuys, s.BuyRounds, minBuyRounds) },
	},
}

func rounds(positions []int) []int {
	if positions == nil {
		return []int{}
	}
	return positions
}

// Evaluate applies every rule to a sample.
func Evaluate(sample Sample) []Verdict {
	verdicts := []Verdict{}
	for _, r := range rules {
		value, ok := r.measure(sample)
		if !ok {
			continue
		}
		// For some metrics lower is better: good is then below bad.
		higherIsBetter := r.good > r.bad
		switch {
		case value == r.good || (value > r.good) == higherIsBetter:
			verdicts = append(verdicts, Verdict{Rule: r.id, Kind: Good, Label: r.goodLabel, Value: value, Threshold: r.good, Unit: r.unit, Rounds: rounds(sample.marks[r.id].good)})
		case value == r.bad || (value < r.bad) == higherIsBetter:
			verdicts = append(verdicts, Verdict{Rule: r.id, Kind: Bad, Label: r.badLabel, Value: value, Threshold: r.bad, Unit: r.unit, Rounds: rounds(sample.marks[r.id].bad)})
		}
	}
	return verdicts
}
