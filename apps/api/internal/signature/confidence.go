package signature

// What a match is worth, measured on 156 attacks of 10 real matches: how often
// the closest round went to the same site, by time elapsed and distance.
var reliability = []struct {
	seconds float64
	// near is the distance of the closest quarter of the matches, and best how
	// often those were right.
	near, best float64
}{
	{10, 0.06, 0.60},
	{20, 0.23, 0.63},
	{30, 0.30, 0.78},
	{45, 0.35, 0.84},
	{60, 0.37, 0.92},
}

const (
	// fadeDistance is how much further a match loses all of its value.
	fadeDistance = 0.25
	// MinConfidence is what it takes to name a strat rather than call it
	// unknown.
	MinConfidence = 0.7
)

// Confidence tells how much a match is worth, from 0 to 1. The same distance
// says more later in the round.
func Confidence(distance, until float64) float64 {
	last := len(reliability) - 1
	near, best := reliability[last].near, reliability[last].best
	if until <= reliability[0].seconds {
		near, best = reliability[0].near, reliability[0].best
	} else {
		for i := 1; i <= last; i++ {
			from, to := reliability[i-1], reliability[i]
			if until <= to.seconds {
				share := (until - from.seconds) / (to.seconds - from.seconds)
				near, best = from.near+share*(to.near-from.near), from.best+share*(to.best-from.best)
				break
			}
		}
	}
	return best * min(1, max(0, 1-(distance-near)/fadeDistance))
}
