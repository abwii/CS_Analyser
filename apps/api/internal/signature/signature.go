// Package signature sums up how a side starts a round, in a form that can be
// compared with another start whoever holds each role.
package signature

import (
	"slices"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// binSeconds is the length of a slice of the round.
	binSeconds = 5
	// MaxSeconds is how far into the round a signature goes.
	MaxSeconds = 60
	maxBins    = MaxSeconds / binSeconds
)

// Signature is what a side did, slice by slice.
type Signature struct {
	// Zones holds, for each slice, the area of every living player.
	Zones [][]string
	// Grenades and Fights are where grenades landed and where players of the
	// side were in a duel.
	Grenades []Event
	Fights   []Event
}

// Event is something that happened somewhere at a given time.
type Event struct {
	// Kind is empty for a duel.
	Kind    string
	Zone    string
	Seconds float64
}

// Of returns the signature of a side in a round. It only covers what the round
// lasted.
func Of(round *matchdata.Round, side string) Signature {
	bins := min(maxBins, int(round.Duration/binSeconds)+1)
	signature := Signature{Zones: make([][]string, bins)}
	for _, player := range round.Players {
		if player.Side != side {
			continue
		}
		counts := make([]map[string]int, bins)
		for _, sample := range round.Tracks[player.SteamID] {
			bin := int(sample.Seconds / binSeconds)
			if sample.Callout == "" || sample.Seconds < 0 || bin >= bins {
				continue
			}
			if counts[bin] == nil {
				counts[bin] = map[string]int{}
			}
			counts[bin][sample.Callout]++
		}
		for bin, zones := range counts {
			if zone := mostSeen(zones); zone != "" {
				signature.Zones[bin] = append(signature.Zones[bin], zone)
			}
		}
	}
	for _, zones := range signature.Zones {
		slices.Sort(zones)
	}

	for _, grenade := range round.Grenades {
		if grenade.Side == side && grenade.Landed != nil && grenade.Landed.Callout != "" && grenade.Landed.Seconds < MaxSeconds {
			signature.Grenades = append(signature.Grenades, Event{grenade.Kind, grenade.Landed.Callout, grenade.Landed.Seconds})
		}
	}
	for _, kill := range round.Kills {
		if !kill.IsDuel() || kill.Seconds >= MaxSeconds {
			continue
		}
		own := kill.Victim
		if kill.Attacker.Side == side {
			own = *kill.Attacker
		}
		if own.Callout != "" {
			signature.Fights = append(signature.Fights, Event{Zone: own.Callout, Seconds: kill.Seconds})
		}
	}
	return signature
}

func mostSeen(counts map[string]int) string {
	best := ""
	for zone, count := range counts {
		if best == "" || count > counts[best] || (count == counts[best] && zone < best) {
			best = zone
		}
	}
	return best
}
