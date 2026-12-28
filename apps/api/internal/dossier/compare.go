package dossier

import (
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const comparedHabits = 5

// Comparison sets what a team usually does against what it did in a match.
type Comparison struct {
	// Topic is site, utility or setup.
	Topic string `json:"topic"`
	Side  string `json:"side"`
	// Site is set for a site, Kind, Zone and the times for a grenade, Player
	// and Zone for a starting position.
	Site     string   `json:"site,omitempty"`
	Kind     string   `json:"kind,omitempty"`
	Zone     string   `json:"zone,omitempty"`
	Player   string   `json:"player,omitempty"`
	Earliest *float64 `json:"earliestSeconds,omitempty"`
	Latest   *float64 `json:"latestSeconds,omitempty"`
	// Expected and Played name rounds of ExpectedRounds and PlayedRounds.
	Expected Share `json:"expected"`
	Played   Share `json:"played"`
}

type Report struct {
	ExpectedRounds []Round      `json:"expectedRounds"`
	PlayedRounds   []Round      `json:"playedRounds"`
	Comparisons    []Comparison `json:"comparisons"`
}

// Compare looks in a match for what the earlier ones announced. It is empty
// when they were too few to announce anything.
func Compare(before, match matchdata.Dataset) Report {
	report := Report{References(before), References(match), []Comparison{}}
	expected, played := analyse(before), analyse(match)

	if attacks := expected.where(matchdata.T, ""); len(attacks) >= MinSample {
		rounds := played.where(matchdata.T, "")
		for _, site := range []string{"A", "B"} {
			report.Comparisons = append(report.Comparisons, Comparison{
				Topic: "site", Side: matchdata.T, Site: site,
				Expected: NewShare(expected.attacksOn(site, attacks), len(attacks)),
				Played:   NewShare(played.attacksOn(site, rounds), len(rounds)),
			})
		}
	}

	for _, side := range []string{matchdata.T, matchdata.CT} {
		habits := expected.habits(side)
		for _, habit := range habits[:min(len(habits), comparedHabits)] {
			rounds := played.where(side, "")
			seen := played.pick(rounds, func(r *matchdata.Round) bool { return repeats(r, habit) })
			report.Comparisons = append(report.Comparisons, Comparison{
				Topic: "utility", Side: side, Kind: habit.Kind, Zone: habit.Zone, Earliest: &habit.Earliest, Latest: &habit.Latest,
				Expected: habit.Share, Played: NewShare(seen, len(rounds)),
			})
		}
	}

	setups := played.setups()
	for _, usual := range expected.setups() {
		if usual.Zones[0].Share.Percent == nil {
			continue
		}
		zone := usual.Zones[0].Zone
		for _, setup := range setups {
			if setup.PlayerID != usual.PlayerID {
				continue
			}
			held := played.pick(setup.Rounds, func(r *matchdata.Round) bool {
				for _, player := range r.OwnPlayers() {
					if id(player.SteamID) == usual.PlayerID {
						return setupZone(r, player.SteamID) == zone
					}
				}
				return false
			})
			report.Comparisons = append(report.Comparisons, Comparison{
				Topic: "setup", Side: matchdata.CT, Player: usual.Name, Zone: zone,
				Expected: usual.Zones[0].Share, Played: NewShare(held, len(setup.Rounds)),
			})
		}
	}
	return report
}

func (a analysis) attacksOn(site string, rounds []int) []int {
	attacked := []int{}
	for _, i := range rounds {
		if a.attacks[i] != nil && a.attacks[i].Site == site {
			attacked = append(attacked, i)
		}
	}
	return attacked
}

func repeats(round *matchdata.Round, habit Habit) bool {
	for _, g := range round.Grenades {
		if g.Side == habit.Side && g.Kind == habit.Kind && g.Thrown != nil && g.Landed != nil && g.Landed.Callout == habit.Zone &&
			g.Thrown.Seconds >= habit.Earliest-repeatWindow/2 && g.Thrown.Seconds <= habit.Latest+repeatWindow/2 {
			return true
		}
	}
	return false
}
