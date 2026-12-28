package signature

import (
	"math"
	"slices"
	"strings"
)

const (
	maxZoneReasons  = 3
	maxEventReasons = 3
	// closeMoment is how far apart, in seconds, two events are told together.
	closeMoment = 10
	// ZoneReason is the kind of a reason about players in an area.
	ZoneReason = "zone"
	// FightReason is the kind of a reason about a duel.
	FightReason = "fight"
)

// Reason is something two starts have in common.
type Reason struct {
	// Kind is zone, fight, or the kind of a grenade.
	Kind string `json:"kind"`
	Zone string `json:"zone"`
	// Players is how many were there in both, for an area.
	Players int `json:"players"`
	// Seconds is when it happened in the first start, and OtherSeconds in the
	// other, for a grenade or a fight.
	Seconds      float64 `json:"seconds"`
	OtherSeconds float64 `json:"otherSeconds"`
}

// Reasons tells what makes two starts look alike, the most telling first.
func Reasons(one, other Signature, until float64) []Reason {
	reasons := zoneReasons(one, other, until)
	events := commonEvents(before(one.Grenades, until), before(other.Grenades, until))
	events = append(events, commonEvents(before(one.Fights, until), before(other.Fights, until))...)
	return append(reasons, events[:min(len(events), maxEventReasons)]...)
}

func zoneReasons(one, other Signature, until float64) []Reason {
	// Time players of both spent in each area.
	shared, together := map[string]int{}, map[string]int{}
	bins := min(len(one.Zones), len(other.Zones), int(math.Ceil(until/binSeconds)))
	for bin := range bins {
		counts := map[string]int{}
		for _, zone := range other.Zones[bin] {
			counts[zone]++
		}
		common := map[string]int{}
		for _, zone := range one.Zones[bin] {
			if common[zone] < counts[zone] && !strings.HasSuffix(zone, "Spawn") {
				common[zone]++
			}
		}
		for zone, players := range common {
			shared[zone] += players
			together[zone] = max(together[zone], players)
		}
	}
	reasons := []Reason{}
	for zone, time := range shared {
		if time >= 2 {
			reasons = append(reasons, Reason{Kind: ZoneReason, Zone: zone, Players: together[zone]})
		}
	}
	slices.SortFunc(reasons, func(a, b Reason) int {
		if shared[a.Zone] != shared[b.Zone] {
			return shared[b.Zone] - shared[a.Zone]
		}
		return strings.Compare(a.Zone, b.Zone)
	})
	return reasons[:min(len(reasons), maxZoneReasons)]
}

func commonEvents(one, other []Event) []Reason {
	reasons := []Reason{}
	used := make([]bool, len(other))
	for _, event := range one {
		for i, candidate := range other {
			if used[i] || candidate.Kind != event.Kind || candidate.Zone != event.Zone || math.Abs(candidate.Seconds-event.Seconds) > closeMoment {
				continue
			}
			used[i] = true
			kind := event.Kind
			if kind == "" {
				kind = FightReason
			}
			reasons = append(reasons, Reason{Kind: kind, Zone: event.Zone, Seconds: event.Seconds, OtherSeconds: candidate.Seconds})
			break
		}
	}
	return reasons
}
