// Package opening tells how a team opens its rounds: where it starts, what it
// takes, and where the round goes.
package opening

import (
	"fmt"
	"strings"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/signature"
)

// Spread is a T start with no more than two players in the same part of the
// map.
const Spread = "spread"

const (
	startFrom, startTo = 12.0, 18.0
	// Most of the space is taken by then when nothing has happened yet.
	spaceFrom, spaceTo = 25.0, 35.0
	// Before an attack, space is what was held just before going in.
	spaceLead, spaceLeadEnd = 10.0, 2.0
	// earlyDuel is the latest a duel says where the CT side played forward.
	earlyDuel = 45.0
	majority  = 3
)

// Opening sums up a round in three steps.
type Opening struct {
	// Start is the part of the map most T players went to, or spread. For the
	// CT side, it is how many players hold A, the middle and B, as in 2-1-2.
	Start string `json:"start"`
	// Space is the place most T players held before the attack. For the CT side,
	// it is where their first duel was. It is empty when there is none.
	Space string `json:"space"`
	// Finish is the site the T team went for, empty when it never got to one.
	Finish string `json:"finish"`
	// Rotated tells that the space taken led to the other site.
	Rotated bool `json:"rotated"`
}

// Of reads the opening of the team in a round.
func Of(round *matchdata.Round, atlas signature.Atlas) Opening {
	opening := Opening{Start: start(round, atlas)}
	attack := round.Attack()
	if attack != nil {
		opening.Finish = attack.Site
	}
	if round.Side == matchdata.CT {
		opening.Space = firstDuel(round)
		return opening
	}
	opening.Space = spaceTaken(round, attack)
	area := atlas.Area(opening.Space)
	opening.Rotated = (area == signature.AreaA && opening.Finish == "B") || (area == signature.AreaB && opening.Finish == "A")
	return opening
}

func start(round *matchdata.Round, atlas signature.Atlas) string {
	counts, known := map[string]int{}, 0
	for _, player := range round.OwnPlayers() {
		if area := atlas.Area(round.ZoneBetween(player.SteamID, startFrom, startTo)); area != "" {
			counts[area]++
			known++
		}
	}
	switch {
	case known == 0:
		return ""
	case round.Side == matchdata.CT:
		return fmt.Sprintf("%d-%d-%d", counts[signature.AreaA], counts[signature.AreaMid], counts[signature.AreaB])
	}
	for _, area := range []string{signature.AreaA, signature.AreaMid, signature.AreaB} {
		if counts[area] >= majority {
			return area
		}
	}
	return Spread
}

func spaceTaken(round *matchdata.Round, attack *matchdata.Attack) string {
	from, to := spaceFrom, spaceTo
	if attack != nil && attack.Entered-spaceLeadEnd < to {
		from, to = attack.Entered-spaceLead, attack.Entered-spaceLeadEnd
	}
	held, best := map[string]int{}, ""
	for _, player := range round.OwnPlayers() {
		zone := round.ZoneBetween(player.SteamID, from, to)
		if zone == "" || strings.HasSuffix(zone, "Spawn") || strings.HasPrefix(zone, "Bombsite") {
			continue
		}
		held[zone]++
		if held[zone] > held[best] || (held[zone] == held[best] && zone < best) {
			best = zone
		}
	}
	return best
}

func firstDuel(round *matchdata.Round) string {
	for _, kill := range round.Kills {
		if kill.Seconds > earlyDuel {
			break
		}
		if !kill.IsDuel() {
			continue
		}
		if kill.Victim.Side == round.Side {
			return kill.Victim.Callout
		}
		return kill.Attacker.Callout
	}
	return ""
}
