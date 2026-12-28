package signature

import (
	"math"
	"math/bits"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// farApart is the distance, in game units, from which two areas have
	// nothing in common.
	farApart = 1500
	// altitudeWeight makes a level above or below count as another place.
	altitudeWeight = 3
	// sameMoment is how far apart, in seconds, two events are unrelated.
	sameMoment = 20
)

// Weights of what is compared.
const (
	zonesWeight    = 0.7
	grenadesWeight = 0.2
	fightsWeight   = 0.1
)

// Atlas knows how far apart the areas of a map are.
type Atlas struct {
	centers map[string]matchdata.Point
}

// NewAtlas learns the areas of a map from where players stood.
func NewAtlas(rounds []*matchdata.Round) Atlas {
	sums, counts := map[string]matchdata.Point{}, map[string]float64{}
	for _, round := range rounds {
		for _, track := range round.Tracks {
			for _, sample := range track {
				sum := sums[sample.Callout]
				sums[sample.Callout] = matchdata.Point{X: sum.X + sample.X, Y: sum.Y + sample.Y, Z: sum.Z + sample.Z}
				counts[sample.Callout]++
			}
		}
	}
	atlas := Atlas{centers: map[string]matchdata.Point{}}
	for zone, sum := range sums {
		atlas.centers[zone] = matchdata.Point{X: sum.X / counts[zone], Y: sum.Y / counts[zone], Z: altitudeWeight * sum.Z / counts[zone]}
	}
	return atlas
}

// between goes from 0 for the same area to 1 for areas far apart.
func (a Atlas) between(one, other string) float64 {
	if one == other {
		return 0
	}
	from, known := a.centers[one]
	to, alsoKnown := a.centers[other]
	if !known || !alsoKnown {
		return 1
	}
	return min(1, matchdata.Distance(from, to)/farApart)
}

// Distance compares the first seconds of two starts, from 0 when they are the
// same to 1 when they have nothing in common.
func (a Atlas) Distance(one, other Signature, until float64) float64 {
	return zonesWeight*a.zonesDistance(one.Zones, other.Zones, until) +
		grenadesWeight*a.eventsDistance(one.Grenades, other.Grenades, until) +
		fightsWeight*a.eventsDistance(one.Fights, other.Fights, until)
}

// zonesDistance lets each slice match the one before or after, so that a team
// a little early or late still plays the same thing.
func (a Atlas) zonesDistance(one, other [][]string, until float64) float64 {
	bins := min(len(one), len(other), int(math.Ceil(until/binSeconds)))
	if bins < 2 {
		return 1
	}
	towards := func(from, to [][]string) (sum, weights float64) {
		// Everyone is at the spawn in the first slice.
		for bin := 1; bin < bins; bin++ {
			best := math.Inf(1)
			for shift := -1; shift <= 1; shift++ {
				if at := bin + shift; at >= 0 && at < bins {
					best = min(best, a.crowdDistance(from[bin], to[at])+shiftCost*math.Abs(float64(shift)))
				}
			}
			// The start looks alike in many plans: the later, the more it says.
			weight := 1 + float64(bin)/2
			sum += weight * best
			weights += weight
		}
		return sum, weights
	}
	there, weights := towards(one[:bins], other[:bins])
	back, _ := towards(other[:bins], one[:bins])
	return min(1, (there+back)/(2*weights))
}

// shiftCost keeps the same timing ahead of a close one.
const shiftCost = 0.05

// crowdDistance pairs the players of two groups at the lowest cost, and
// averages it. A player without a counterpart costs half.
func (a Atlas) crowdDistance(one, other []string) float64 {
	if len(one) > len(other) {
		one, other = other, one
	}
	if len(other) == 0 {
		return 0
	}
	if len(other) > 16 {
		other = other[:16]
		one = one[:min(len(one), 16)]
	}
	const alone = 0.5
	var apart [16][16]float64
	for i, from := range one {
		for j, to := range other {
			apart[i][j] = a.between(from, to)
		}
	}
	// costs[set] is the lowest cost to pair the first players of one with a set
	// of the other.
	costs := make([]float64, 1<<len(other))
	for set := 1; set < len(costs); set++ {
		costs[set] = math.Inf(1)
		paired := bits.OnesCount(uint(set))
		if paired > len(one) {
			continue
		}
		for player := range other {
			if set&(1<<player) != 0 {
				costs[set] = min(costs[set], costs[set&^(1<<player)]+apart[paired-1][player])
			}
		}
	}
	best := math.Inf(1)
	for set, cost := range costs {
		if bits.OnesCount(uint(set)) == len(one) {
			best = min(best, cost)
		}
	}
	return (best + alone*float64(len(other)-len(one))) / float64(len(other))
}

// eventsDistance pairs events of the same kind, closest first in time and
// place. One without a counterpart costs 1.
func (a Atlas) eventsDistance(one, other []Event, until float64) float64 {
	one, other = before(one, until), before(other, until)
	if len(one)+len(other) == 0 {
		return 0
	}
	used := make([]bool, len(other))
	matched := 0.0
	for _, event := range one {
		best, found := 1.0, -1
		for i, candidate := range other {
			if !used[i] && candidate.Kind == event.Kind {
				if cost := a.eventDistance(event, candidate); cost < best {
					best, found = cost, i
				}
			}
		}
		if found >= 0 {
			used[found] = true
			matched += 1 - best
		}
	}
	return 1 - 2*matched/float64(len(one)+len(other))
}

func (a Atlas) eventDistance(one, other Event) float64 {
	return min(1, a.between(one.Zone, other.Zone)+math.Abs(one.Seconds-other.Seconds)/sameMoment)
}

func before(events []Event, until float64) []Event {
	kept := make([]Event, 0, len(events))
	for _, event := range events {
		if event.Seconds < until {
			kept = append(kept, event)
		}
	}
	return kept
}
