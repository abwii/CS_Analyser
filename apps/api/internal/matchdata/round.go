package matchdata

import "strings"

// siteCrowd is how many attackers standing on a site at once make an attack:
// one alone may only be looking for information.
const siteCrowd = 2

// OwnPlayers are the players of the team, whatever happened to them.
func (r *Round) OwnPlayers() []Player {
	own := []Player{}
	for _, player := range r.Players {
		if player.Side == r.Side {
			own = append(own, player)
		}
	}
	return own
}

// OpeningKill is the first kill between opponents, nil when there was none.
func (r *Round) OpeningKill() *Kill {
	for i := range r.Kills {
		if kill := &r.Kills[i]; kill.Attacker != nil && kill.Attacker.Side != kill.Victim.Side && kill.Seconds <= r.Duration {
			return kill
		}
	}
	return nil
}

// Attack is where the T team went, and when it got there.
type Attack struct {
	Site    string
	Entered float64
}

// Attack returns the site the T team of the round went for: the one with the
// bomb, or else the first one several of them stood on at once. It is nil when
// they never got to a site.
func (r *Round) Attack() *Attack {
	type moment struct {
		site string
		slot int
	}
	crowds := map[moment]int{}
	times := map[moment]float64{}
	for steamID, track := range r.Tracks {
		if r.sideOf(steamID) != T {
			continue
		}
		for _, s := range track {
			site, onSite := strings.CutPrefix(s.Callout, "Bombsite")
			if !onSite || s.Seconds > r.Duration || (r.Planted != nil && s.Seconds > *r.Planted) {
				continue
			}
			at := moment{site, int(s.Seconds / 2)}
			crowds[at]++
			if first, seen := times[at]; !seen || s.Seconds < first {
				times[at] = s.Seconds
			}
		}
	}
	first := func(site string, crowd int) *Attack {
		var found *Attack
		for at, count := range crowds {
			if count < crowd || (site != "" && at.site != site) {
				continue
			}
			if found == nil || times[at] < found.Entered || (times[at] == found.Entered && at.site < found.Site) {
				found = &Attack{at.site, times[at]}
			}
		}
		return found
	}
	if r.Planted == nil || r.Site == "" {
		return first("", siteCrowd)
	}
	if attack := first(r.Site, siteCrowd); attack != nil {
		return attack
	}
	if attack := first(r.Site, 1); attack != nil {
		return attack
	}
	return &Attack{r.Site, *r.Planted}
}

func (r *Round) sideOf(steamID int64) string {
	for _, player := range r.Players {
		if player.SteamID == steamID {
			return player.Side
		}
	}
	return ""
}

// LastAlive is a player left alone against at least one opponent.
type LastAlive struct {
	SteamID int64
	Seconds float64
	Enemies int
}

// LastAlive returns the first time a player of the given side was left alone
// against opponents still alive, nil when it did not happen.
func (r *Round) LastAlive(side string) *LastAlive {
	alive := map[int64]string{}
	for _, player := range r.Players {
		alive[player.SteamID] = player.Side
	}
	count := func(of string) (players int, last int64) {
		for steamID, playerSide := range alive {
			if playerSide == of {
				players++
				last = steamID
			}
		}
		return players, last
	}
	enemy := T
	if side == T {
		enemy = CT
	}
	if own, _ := count(side); own < 2 {
		return nil
	}
	for _, kill := range r.Kills {
		if kill.Seconds > r.Duration {
			break
		}
		delete(alive, kill.Victim.SteamID)
		own, last := count(side)
		enemies, _ := count(enemy)
		if own == 1 && enemies > 0 {
			return &LastAlive{last, kill.Seconds, enemies}
		}
		if own == 0 {
			return nil
		}
	}
	return nil
}

// ZoneBetween is the area a player spent the most time in between two moments,
// empty when they were dead or nowhere known.
func (r *Round) ZoneBetween(steamID int64, from, to float64) string {
	counts := map[string]int{}
	best := ""
	for _, s := range r.Tracks[steamID] {
		if s.Seconds < from || s.Seconds > to || s.Callout == "" {
			continue
		}
		counts[s.Callout]++
		if counts[s.Callout] > counts[best] {
			best = s.Callout
		}
	}
	return best
}
