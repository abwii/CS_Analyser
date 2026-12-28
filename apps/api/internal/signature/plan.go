package signature

import (
	"iter"
	"slices"
)

// Plan is what one player is meant to do.
type Plan struct {
	// Zone is where they play, for want of moves.
	Zone     string
	Moves    []Event
	Grenades []Event
}

// OfPlan returns the signature of a plan as if it had been played: everyone
// leaves the spawn at once and stays where the plan last put them.
func OfPlan(spawn string, end float64, players iter.Seq[Plan]) Signature {
	bins := maxBins
	if end > 0 {
		bins = min(maxBins, int(end/binSeconds)+1)
	}
	signature := Signature{Zones: make([][]string, bins)}
	for player := range players {
		zone := player.Zone
		if len(player.Moves) > 0 {
			zone = player.Moves[0].Zone
		}
		next := 0
		for bin := range bins {
			for next < len(player.Moves) && player.Moves[next].Seconds < float64(bin+1)*binSeconds {
				zone = player.Moves[next].Zone
				next++
			}
			switch {
			case bin == 0:
				signature.Zones[bin] = append(signature.Zones[bin], spawn)
			case zone != "":
				signature.Zones[bin] = append(signature.Zones[bin], zone)
			}
		}
		signature.Grenades = append(signature.Grenades, player.Grenades...)
	}
	for _, zones := range signature.Zones {
		slices.Sort(zones)
	}
	return signature
}
