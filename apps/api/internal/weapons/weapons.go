// Package weapons tells what a player wins and loses with each weapon.
package weapons

import (
	"math"
	"slices"
	"strings"

	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// MinSample is how many duels it takes to say anything about them.
	MinSample = 20
	// sureGap is how many times the usual effect of chance two shares must
	// differ by. A page compares a dozen of them, so one in a hundred may be
	// wrong rather than one in twenty.
	sureGap = 2.6

	unitsPerMetre = 39.37
	closeMetres   = 12
	longMetres    = 22
)

// Group ids. Empty hands are those of a player who did not hold a gun.
const (
	All     = "all"
	Rifles  = "rifle"
	AWP     = "awp"
	Pistols = "pistol"
	SMGs    = "smg"
	Others  = "other"
	NoGun   = "none"
)

var groupOf = map[string]string{
	"ak47": Rifles, "m4a1": Rifles, "m4a1_silencer": Rifles, "galilar": Rifles, "famas": Rifles, "aug": Rifles, "sg556": Rifles,
	"awp":   AWP,
	"glock": Pistols, "usp_silencer": Pistols, "hkp2000": Pistols, "p250": Pistols, "elite": Pistols, "fiveseven": Pistols,
	"tec9": Pistols, "cz75a": Pistols, "deagle": Pistols, "revolver": Pistols,
	"mac10": SMGs, "mp9": SMGs, "mp7": SMGs, "mp5sd": SMGs, "ump45": SMGs, "p90": SMGs, "bizon": SMGs,
	"ssg08": Others, "scar20": Others, "g3sg1": Others, "nova": Others, "xm1014": Others, "mag7": Others, "sawedoff": Others,
	"negev": Others, "m249": Others,
}

func group(weapon string) string {
	if id, ok := groupOf[weapon]; ok {
		return id
	}
	return NoGun
}

// Tally adds up duels. Kills and headshots come from every match, won and lost
// duels from those that tell what each victim held.
type Tally struct {
	Kills     int `json:"kills"`
	Headshots int `json:"headshots"`
	Won       int `json:"won"`
	Lost      int `json:"lost"`
}

func (t Tally) duels() int { return t.Won + t.Lost }

// Verdict compares a share of duels won with another one. It is empty when the
// samples are too small or the gap can be luck.
type Verdict string

const (
	Better Verdict = "better"
	Worse  Verdict = "worse"
)

func compare(a, b Tally) Verdict {
	if a.duels() < MinSample || b.duels() < MinSample {
		return ""
	}
	ofA, ofB := float64(a.duels()), float64(b.duels())
	usual := float64(a.Won+b.Won) / (ofA + ofB)
	spread := math.Sqrt(usual * (1 - usual) * (1/ofA + 1/ofB))
	gap := float64(a.Won)/ofA - float64(b.Won)/ofB
	switch {
	case spread == 0 || math.Abs(gap) < sureGap*spread:
		return ""
	case gap > 0:
		return Better
	}
	return Worse
}

// Line is what happened with a weapon, a group of weapons or at a distance.
type Line struct {
	ID string `json:"id"`
	// Now is the period asked for, Before as many matches just before it, and
	// Mates the teammates in the matches of the period.
	Now      Tally   `json:"now"`
	Before   Tally   `json:"before"`
	Mates    Tally   `json:"mates"`
	VsBefore Verdict `json:"vsBefore"`
	VsMates  Verdict `json:"vsMates"`
	// Rounds of the duels won and lost over the period, by position.
	WonRounds  []int `json:"wonRounds"`
	LostRounds []int `json:"lostRounds"`
}

// Group is a kind of weapon.
type Group struct {
	Line
	Weapons   []*Line `json:"weapons"`
	Distances []*Line `json:"distances"`
}

// Report is what GET /players/{id}/weapons answers.
type Report struct {
	MinSample     int `json:"minSample"`
	Matches       int `json:"matches"`
	BeforeMatches int `json:"beforeMatches"`
	// DuelMatches are the matches of the period that tell what each victim
	// held.
	DuelMatches int      `json:"duelMatches"`
	Groups      []*Group `json:"groups"`
	// MostLost is the weapon with the most duels lost, and Weakest the one with
	// which the player surely wins a smaller share than with the others. Both
	// are empty when there is too little to tell.
	MostLost string          `json:"mostLost"`
	Weakest  string          `json:"weakest"`
	Rounds   []dossier.Round `json:"rounds"`
}

type period int

const (
	now period = iota
	before
	mates
)

func (l *Line) tally(when period) *Tally {
	return []*Tally{&l.Now, &l.Before, &l.Mates}[when]
}

type builder struct {
	groups map[string]*Group
}

func newLine(id string) Line { return Line{ID: id, WonRounds: []int{}, LostRounds: []int{}} }

func find(lines *[]*Line, id string) *Line {
	for _, line := range *lines {
		if line.ID == id {
			return line
		}
	}
	line := newLine(id)
	*lines = append(*lines, &line)
	return &line
}

// each applies a change to every line a weapon and a distance belong to.
func (b builder) each(weapon, distance string, change func(*Line)) {
	for _, id := range []string{All, group(weapon)} {
		if b.groups[id] == nil {
			b.groups[id] = &Group{Line: newLine(id), Weapons: []*Line{}, Distances: []*Line{}}
		}
		change(&b.groups[id].Line)
		change(find(&b.groups[id].Weapons, weapon))
		if distance != "" {
			change(find(&b.groups[id].Distances, distance))
		}
	}
}

func distance(kill matchdata.Kill) string {
	if kill.Attacker.At == nil || kill.Victim.At == nil {
		return ""
	}
	switch metres := matchdata.Distance(*kill.Attacker.At, *kill.Victim.At) / unitsPerMetre; {
	case metres < closeMetres:
		return "close"
	case metres < longMetres:
		return "medium"
	}
	return "long"
}

func addRound(rounds *[]int, at int) {
	if len(*rounds) == 0 || (*rounds)[len(*rounds)-1] != at {
		*rounds = append(*rounds, at)
	}
}

// build sums up the rounds of a player, oldest match first, over their latest
// matches and as many before.
func build(data matchdata.Dataset, steamID int64, latest int) Report {
	demos, tells := []int64{}, map[int64]bool{}
	for _, round := range data.Rounds {
		if !slices.Contains(demos, round.DemoID) {
			demos = append(demos, round.DemoID)
		}
		for _, kill := range round.Kills {
			tells[round.DemoID] = tells[round.DemoID] || kill.VictimWeapon != ""
		}
	}
	start := max(0, len(demos)-latest)
	report := Report{MinSample: MinSample, Matches: len(demos) - start, BeforeMatches: start, Groups: []*Group{}, Rounds: []dossier.Round{}}
	for _, id := range demos[start:] {
		if tells[id] {
			report.DuelMatches++
		}
	}

	b := builder{map[string]*Group{}}
	kept := matchdata.Dataset{}
	for _, round := range data.Rounds {
		recent := slices.Index(demos, round.DemoID) >= start
		if recent {
			kept.Rounds = append(kept.Rounds, round)
		}
		at := len(kept.Rounds) - 1
		for _, kill := range round.Kills {
			// A grenade or a fire is no duel.
			if !kill.IsDuel() || group(kill.Weapon) == NoGun {
				continue
			}
			for _, side := range []struct {
				fighter matchdata.Fighter
				weapon  string
				won     bool
			}{{*kill.Attacker, kill.Weapon, true}, {kill.Victim, kill.VictimWeapon, false}} {
				mine := side.fighter.SteamID == steamID
				when := now
				switch {
				case mine && !recent:
					when = before
				case !mine && recent && side.fighter.Side == round.Side:
					when = mates
				case !mine:
					continue
				}
				if !side.won && !tells[round.DemoID] {
					continue
				}
				// The body fell before a weapon was seen in hand.
				if side.weapon == "" {
					continue
				}
				b.each(side.weapon, distance(kill), func(line *Line) {
					tally := line.tally(when)
					if side.won {
						tally.Kills++
						if kill.Headshot {
							tally.Headshots++
						}
						if tells[round.DemoID] {
							tally.Won++
						}
					} else {
						tally.Lost++
					}
					if when == now && side.won {
						addRound(&line.WonRounds, at)
					} else if when == now {
						addRound(&line.LostRounds, at)
					}
				})
			}
		}
	}

	report.Rounds = dossier.References(kept)
	report.finish(b.groups)
	return report
}

func (r *Report) finish(groups map[string]*Group) {
	settle := func(line *Line) {
		line.VsBefore, line.VsMates = compare(line.Now, line.Before), compare(line.Now, line.Mates)
	}
	// What only the teammates or an older period used says nothing.
	unused := func(line *Line) bool { return line.Now == Tally{} }
	for _, id := range []string{All, Rifles, AWP, Pistols, SMGs, Others, NoGun} {
		group := groups[id]
		if group == nil || unused(&group.Line) {
			continue
		}
		settle(&group.Line)
		group.Weapons = slices.DeleteFunc(group.Weapons, unused)
		group.Distances = slices.DeleteFunc(group.Distances, unused)
		for _, line := range slices.Concat(group.Weapons, group.Distances) {
			settle(line)
		}
		slices.SortFunc(group.Weapons, func(a, b *Line) int {
			if gap := (b.Now.Kills + b.Now.Lost) - (a.Now.Kills + a.Now.Lost); gap != 0 {
				return gap
			}
			return strings.Compare(a.ID, b.ID)
		})
		order := []string{"close", "medium", "long"}
		slices.SortFunc(group.Distances, func(a, b *Line) int { return slices.Index(order, a.ID) - slices.Index(order, b.ID) })
		r.Groups = append(r.Groups, group)
	}
	if len(r.Groups) == 0 {
		return
	}

	all, lost, weakest := r.Groups[0], 0, 1.0
	for _, line := range all.Weapons {
		if groupOf[line.ID] == "" || line.Now.duels() < MinSample {
			continue
		}
		if line.Now.Lost > lost {
			r.MostLost, lost = line.ID, line.Now.Lost
		}
		rest := Tally{Won: -line.Now.Won, Lost: -line.Now.Lost}
		for _, other := range all.Weapons {
			if groupOf[other.ID] != "" {
				rest.Won += other.Now.Won
				rest.Lost += other.Now.Lost
			}
		}
		if share := float64(line.Now.Won) / float64(line.Now.duels()); share < weakest && compare(line.Now, rest) == Worse {
			r.Weakest, weakest = line.ID, share
		}
	}
}
