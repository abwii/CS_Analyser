// Package quiz asks where an attack goes from its first seconds.
package quiz

import (
	"math"

	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/opening"
	"github.com/wbach/cs-analyser/apps/api/internal/signature"
)

const (
	// StopSeconds is when the replay stops to ask.
	StopSeconds = 20
	// SeriesLength is how many rounds a series has.
	SeriesLength = 10
	// notBefore leaves out the attacks that are already on a site when the
	// replay stops.
	notBefore = StopSeconds + 2
	// attackers must be left for the question to make sense.
	attackers = 3
	// after is how long to watch once the attack is on the site.
	after = 6
)

// TurnsBack is the answer when the attack shows up on one side of the map and
// ends on the other site.
const TurnsBack = "back"

// Question is a round to read.
type Question struct {
	dossier.Round
	// Answer is A, B or back.
	Answer string `json:"answer"`
	// Site is where the attack ends.
	Site string `json:"site"`
	// Guess is the site the attackers are closest to when the replay stops,
	// which is all the application goes by. It is empty when it cannot tell.
	Guess string `json:"guess"`
	// Until is when the outcome is known, in seconds.
	Until float64 `json:"until"`
}

// fits leaves out the rounds that end before the attack gets to a site: nothing
// in their first seconds tells it.
func fits(round *matchdata.Round, attack *matchdata.Attack) bool {
	return attack != nil && attack.Entered >= notBefore && (attack.Site == "A" || attack.Site == "B") &&
		round.Alive(matchdata.T, StopSeconds) >= attackers
}

// siteCentres are the middles of what was walked on each site.
func siteCentres(rounds []*matchdata.Round) map[string]matchdata.Point {
	sums, counts := map[string]matchdata.Point{}, map[string]float64{}
	for _, round := range rounds {
		for _, track := range round.Tracks {
			for _, at := range track {
				if at.Callout == "BombsiteA" || at.Callout == "BombsiteB" {
					site := at.Callout[len("Bombsite"):]
					sum := sums[site]
					sums[site] = matchdata.Point{X: sum.X + at.X, Y: sum.Y + at.Y, Z: sum.Z + at.Z}
					counts[site]++
				}
			}
		}
	}
	for site, sum := range sums {
		sums[site] = matchdata.Point{X: sum.X / counts[site], Y: sum.Y / counts[site], Z: sum.Z / counts[site]}
	}
	return sums
}

func closestSite(round *matchdata.Round, centres map[string]matchdata.Point) string {
	a, knownA := centres["A"]
	b, knownB := centres["B"]
	closerToB, seen := 0.0, false
	for _, player := range round.Players {
		if player.Side != matchdata.T {
			continue
		}
		if died, dead := round.DiedAt(player.SteamID); dead && died <= StopSeconds {
			continue
		}
		if at, known := round.PositionAt(player.SteamID, StopSeconds); known {
			closerToB += matchdata.Distance(at.Point, a) - matchdata.Distance(at.Point, b)
			seen = true
		}
	}
	switch {
	case !knownA || !knownB || !seen:
		return ""
	case closerToB > 0:
		return "B"
	}
	return "A"
}

// ask turns the rounds of a side into questions, in the same order.
func ask(data matchdata.Dataset, side string) []Question {
	kept := matchdata.Dataset{}
	attacks := []matchdata.Attack{}
	for _, round := range data.Rounds {
		if round.Side != side {
			continue
		}
		if attack := round.Attack(); fits(round, attack) {
			kept.Rounds = append(kept.Rounds, round)
			attacks = append(attacks, *attack)
		}
	}
	atlas, centres := signature.NewAtlas(data.Rounds), siteCentres(data.Rounds)
	questions := []Question{}
	for i, reference := range dossier.References(kept) {
		// An attack is read from its own side, even when the team defends.
		round, attack := *kept.Rounds[i], attacks[i]
		round.Side = matchdata.T
		question := Question{
			Round: reference, Answer: attack.Site, Site: attack.Site, Guess: closestSite(&round, centres),
			Until: math.Min(round.Duration, attack.Entered+after),
		}
		if opening.Of(&round, atlas).Rotated {
			question.Answer = TurnsBack
		}
		questions = append(questions, question)
	}
	return questions
}
