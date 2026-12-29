package dossier

import (
	"math"
	"math/rand/v2"
	"sort"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// MinChangeMatches is how many matches on a map it takes to compare two
	// periods: with fewer, even the largest gap can be luck.
	MinChangeMatches = 7
	// recentMatches is the most that count as the present.
	recentMatches = 5
	// smallestGap leaves out what would not change a preparation.
	smallestGap = 0.15
	// luck is how often chance alone may announce anything at all, in the
	// whole list of a team.
	luck   = 0.05
	shares = 2000
	// comparedZones is how many areas are followed for the team and for each
	// player.
	comparedZones = 3
)

// MapChanges is what a team does differently on a map in its last matches.
type MapChanges struct {
	MapName       string `json:"mapName"`
	BeforeMatches int    `json:"beforeMatches"`
	// NowMatches is 0 when there are too few matches to compare.
	NowMatches int `json:"nowMatches"`
	// Since is when the last matches start.
	Since *time.Time `json:"since"`
	// Expected is what the team did before, and Played what it does now. Both
	// name rounds of this list.
	Rounds  []Round      `json:"rounds"`
	Changes []Comparison `json:"changes"`
}

// followed is something a team does in some of its rounds.
type followed struct {
	comparison Comparison
	// could are the rounds where it could have happened, did those where it
	// has.
	could, did []int
	// Same, counted by match.
	of, seen []float64
	gap      float64
}

type mapHistory struct {
	result MapChanges
	// matches tells which match a round is from, the oldest being 0.
	matches []int
	habits  []*followed
	played  int
	recent  int
}

// Changes compares the last matches on each map with those before. A gap is
// only told when sharing the same matches at random between the two periods
// would rarely give one as large, on any habit of any map. Rounds of a match
// are not shared: a team often repeats the plan of the day.
func Changes(data matchdata.Dataset) []MapChanges {
	histories := []*mapHistory{}
	byMap := map[string]*matchdata.Dataset{}
	names := []string{}
	for _, round := range data.Rounds {
		if byMap[round.MapName] == nil {
			byMap[round.MapName] = &matchdata.Dataset{Names: data.Names}
			names = append(names, round.MapName)
		}
		byMap[round.MapName].Rounds = append(byMap[round.MapName].Rounds, round)
	}
	sort.Strings(names)
	for _, name := range names {
		histories = append(histories, newHistory(name, *byMap[name]))
	}

	largest := largestByLuck(histories)
	changes := make([]MapChanges, 0, len(histories))
	for _, h := range histories {
		for _, habit := range h.habits {
			if beaten := sort.SearchFloat64s(largest, habit.gap-1e-9); float64(1+len(largest)-beaten)/float64(1+len(largest)) > luck {
				continue
			}
			before, now := h.split(habit.did)
			couldBefore, couldNow := h.split(habit.could)
			comparison := habit.comparison
			comparison.Expected, comparison.Played = NewShare(before, len(couldBefore)), NewShare(now, len(couldNow))
			if math.Abs(ratio(len(before), len(couldBefore))-ratio(len(now), len(couldNow))) >= smallestGap {
				h.result.Changes = append(h.result.Changes, comparison)
			}
		}
		changes = append(changes, h.result)
	}
	return changes
}

func ratio(count, of int) float64 { return float64(count) / float64(max(1, of)) }

func newHistory(name string, data matchdata.Dataset) *mapHistory {
	h := &mapHistory{matches: make([]int, len(data.Rounds))}
	for i, round := range data.Rounds {
		if i > 0 && round.DemoID != data.Rounds[i-1].DemoID {
			h.played++
		}
		h.matches[i] = h.played
	}
	h.played++
	h.result = MapChanges{MapName: name, BeforeMatches: h.played, Rounds: []Round{}, Changes: []Comparison{}}
	if h.played < MinChangeMatches {
		return h
	}
	h.recent = min(recentMatches, h.played/2)
	h.result.BeforeMatches, h.result.NowMatches = h.played-h.recent, h.recent
	h.result.Rounds = References(data)
	for i, match := range h.matches {
		if match == h.played-h.recent {
			h.result.Since = &data.Rounds[i].PlayedAt
			break
		}
	}

	// What to follow comes from every match: choosing it from the last ones
	// would find changes where there are none.
	h.habits = analyse(data).followed()
	last := make([]bool, h.played)
	for i := range last {
		last[i] = i >= h.played-h.recent
	}
	for _, habit := range h.habits {
		habit.of, habit.seen = h.count(habit.could), h.count(habit.did)
		habit.gap = habit.gapFor(last)
	}
	return h
}

func (h *mapHistory) count(rounds []int) []float64 {
	counts := make([]float64, h.played)
	for _, i := range rounds {
		counts[h.matches[i]]++
	}
	return counts
}

func (h *mapHistory) split(rounds []int) (before, now []int) {
	for _, i := range rounds {
		if h.matches[i] < h.played-h.recent {
			before = append(before, i)
		} else {
			now = append(now, i)
		}
	}
	return before, now
}

// gapFor is the difference between two groups of matches, in standard errors
// so that frequent and rare habits compare.
func (f *followed) gapFor(recent []bool) float64 {
	var ofBefore, ofNow, seenBefore, seenNow float64
	for i, now := range recent {
		if now {
			ofNow += f.of[i]
			seenNow += f.seen[i]
		} else {
			ofBefore += f.of[i]
			seenBefore += f.seen[i]
		}
	}
	if ofBefore < MinSample || ofNow < MinSample {
		return 0
	}
	overall := (seenBefore + seenNow) / (ofBefore + ofNow)
	if overall == 0 || overall == 1 {
		return 0
	}
	return math.Abs(seenNow/ofNow-seenBefore/ofBefore) / math.Sqrt(overall*(1-overall)*(1/ofNow+1/ofBefore))
}

// largestByLuck shares the matches of every map at random, many times, and
// sorts the largest gap each time gave.
func largestByLuck(histories []*mapHistory) []float64 {
	random := rand.New(rand.NewPCG(1, 2))
	largest := make([]float64, shares)
	for i := range largest {
		for _, h := range histories {
			if h.recent == 0 {
				continue
			}
			recent := make([]bool, h.played)
			for _, match := range random.Perm(h.played)[:h.recent] {
				recent[match] = true
			}
			for _, habit := range h.habits {
				largest[i] = max(largest[i], habit.gapFor(recent))
			}
		}
	}
	sort.Float64s(largest)
	return largest
}

// followed lists the habits worth comparing over time.
func (a analysis) followed() []*followed {
	habits := []*followed{}
	add := func(c Comparison, could, did []int) {
		if len(could) >= 2*MinSample {
			habits = append(habits, &followed{comparison: c, could: could, did: did})
		}
	}

	attacks := a.where(matchdata.T, "")
	for _, site := range []string{"A", "B"} {
		add(Comparison{Topic: "site", Side: matchdata.T, Site: site}, attacks, a.attacksOn(site, attacks))
	}
	for _, side := range []string{matchdata.T, matchdata.CT} {
		rounds := a.where(side, "")
		for _, habit := range a.habits(side) {
			add(
				Comparison{Topic: "utility", Side: side, Kind: habit.Kind, Zone: habit.Zone, Earliest: &habit.Earliest, Latest: &habit.Latest},
				rounds, a.pick(rounds, func(r *matchdata.Round) bool { return repeats(r, habit) }),
			)
		}
	}
	full := a.where(matchdata.CT, matchdata.Full)
	zones := a.zones(full)
	for _, zone := range zones[:min(len(zones), comparedZones)] {
		add(Comparison{Topic: "hold", Side: matchdata.CT, Zone: zone.Zone}, full, zone.Share.Rounds)
	}
	for _, setup := range a.setups() {
		for _, zone := range setup.Zones[:min(len(setup.Zones), comparedZones)] {
			add(Comparison{Topic: "setup", Side: matchdata.CT, Player: setup.Name, Zone: zone.Zone}, setup.Rounds, zone.Share.Rounds)
		}
	}
	for _, player := range a.players() {
		for _, side := range []string{matchdata.T, matchdata.CT} {
			played := a.pick(a.where(side, ""), func(r *matchdata.Round) bool {
				for _, p := range r.OwnPlayers() {
					if id(p.SteamID) == player.PlayerID {
						return true
					}
				}
				return false
			})
			awp := player.AWPT
			if side == matchdata.CT {
				awp = player.AWPCT
			}
			add(Comparison{Topic: "awp", Side: side, Player: player.Name}, played, awp.Rounds)
		}
	}
	return habits
}
