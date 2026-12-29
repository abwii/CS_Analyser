package habits

import (
	"slices"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// blindSeconds is how long an enemy has to be blind for the flash to count.
	blindSeconds = 1.0
	// minTeammates is how many have to be known to compare a buy with theirs.
	minTeammates = 3
	// buyGap is the least difference in equipment, in dollars, that matters.
	buyGap = 1500
	// multiKill is what makes a round one of high damage.
	multiKill = 2
)

// marks are the rounds behind a rule, by position in the list of the habits.
type marks struct{ good, bad []int }

func (s *Sample) mark(id RuleID, good bool, round int) {
	if s.marks == nil {
		s.marks = map[RuleID]marks{}
	}
	found := s.marks[id]
	if good {
		found.good = append(found.good, round)
	} else {
		found.bad = append(found.bad, round)
	}
	s.marks[id] = found
}

// observe adds what a player did in one match to a sample: the utility and the
// buys, which are only known round by round, and the rounds behind each rule.
func (s *Sample) observe(rounds []*matchdata.Round, positions []int, steamID int64) {
	areas := map[string][]int{}
	for i, round := range rounds {
		at := positions[i]
		s.observeFights(round, at, steamID)
		s.observeUtility(round, at, steamID)
		s.observeBuy(round, at, steamID)
		s.observeAim(round, at, steamID)
		if round.Side == matchdata.CT {
			if area := round.ZoneBetween(steamID, setupSeconds, setupSeconds+2); area != "" {
				areas[area] = append(areas[area], at)
			}
		}
	}
	usual := ""
	for area, held := range areas {
		if len(held) > len(areas[usual]) || (len(held) == len(areas[usual]) && area < usual) {
			usual = area
		}
	}
	for area, held := range areas {
		for _, at := range held {
			s.mark(RuleSetups, area != usual, at)
		}
	}
}

func (s *Sample) observeFights(round *matchdata.Round, at int, steamID int64) {
	kills, helped := 0, false
	var death *matchdata.Kill
	for i := range round.Kills {
		kill := &round.Kills[i]
		if kill.IsDuel() && kill.Attacker.SteamID == steamID {
			kills++
		}
		if kill.AssisterID != nil && *kill.AssisterID == steamID && kill.Victim.Side != round.Side {
			helped = true
		}
		if kill.Victim.SteamID == steamID {
			death = kill
		}
	}
	traded := false
	if death != nil {
		_, traded = round.Trade(*death)
		s.mark(RuleTrades, traded, at)
	}
	s.mark(RuleKAST, kills > 0 || helped || death == nil || traded, at)
	s.mark(RuleSurvival, death == nil, at)
	if kills >= multiKill {
		s.mark(RuleDamage, true, at)
	} else if kills == 0 && !helped {
		s.mark(RuleDamage, false, at)
	}
	if opening := round.OpeningKill(); opening != nil {
		if opening.Attacker.SteamID == steamID {
			s.mark(RuleOpenings, true, at)
		} else if opening.Victim.SteamID == steamID {
			s.mark(RuleOpenings, false, at)
		}
	}
}

func (s *Sample) observeUtility(round *matchdata.Round, at int, steamID int64) {
	s.UtilityRounds++
	enemies, teammates, flashes, followed, damage := 0, 0, 0, 0, 0
	for _, grenade := range round.Grenades {
		if grenade.SteamID != steamID || grenade.Thrown == nil {
			continue
		}
		if grenade.Kind == "he" || grenade.Kind == "molotov" {
			damage += grenade.Damage
		}
		if grenade.Kind != "flash" || grenade.Landed == nil {
			continue
		}
		flashes++
		blinded, turned := 0, false
		for _, blind := range grenade.Blinds {
			switch {
			case blind.Seconds < blindSeconds:
			case blind.Enemy:
				blinded++
				turned = turned || killedWhileBlind(round, blind, grenade.Landed.Seconds)
			case blind.SteamID != steamID:
				teammates++
			}
		}
		enemies += blinded
		if turned {
			followed++
		}
	}
	s.Flashes += flashes
	s.EnemiesBlinded += enemies
	s.TeammatesBlinded += teammates
	s.FlashKills += followed
	s.UtilityDamage += damage
	if flashes > 0 {
		s.mark(RuleFlashes, enemies > 0, at)
		s.mark(RuleFlashKills, followed > 0, at)
		s.mark(RuleTeamFlashes, teammates == 0, at)
	}
	s.mark(RuleUtilityDamage, damage > 0, at)

	for _, player := range round.Players {
		if player.SteamID == steamID && player.UnusedUtility != nil {
			s.UtilityDeaths++
			s.UnusedUtility += *player.UnusedUtility
			s.mark(RuleUnusedUtility, *player.UnusedUtility == 0, at)
		}
	}
}

func (s *Sample) observeAim(round *matchdata.Round, at int, steamID int64) {
	for _, player := range round.Players {
		if player.SteamID != steamID || player.Aim == nil {
			continue
		}
		s.Bursts += player.Aim.Bursts
		s.StillBursts += player.Aim.StillBursts
		if player.Aim.Bursts > 0 {
			s.mark(RuleStopping, 2*player.Aim.StillBursts >= player.Aim.Bursts, at)
		}
	}
}

func killedWhileBlind(round *matchdata.Round, blind matchdata.Blind, from float64) bool {
	return slices.ContainsFunc(round.Kills, func(kill matchdata.Kill) bool {
		return kill.IsDuel() && kill.Victim.SteamID == blind.SteamID && kill.Seconds >= from && kill.Seconds <= from+blind.Seconds
	})
}

// observeBuy compares what a player holds with the others: poor in a full buy,
// or rich in an eco.
func (s *Sample) observeBuy(round *matchdata.Round, at int, steamID int64) {
	if round.Buy != matchdata.Full && round.Buy != matchdata.Eco {
		return
	}
	own, others := -1, []int{}
	for _, player := range round.OwnPlayers() {
		if player.SteamID == steamID {
			own = player.Equipment
		} else {
			others = append(others, player.Equipment)
		}
	}
	if own < 0 || len(others) < minTeammates {
		return
	}
	slices.Sort(others)
	usual := (others[(len(others)-1)/2] + others[len(others)/2]) / 2
	outOfStep := own > 2*usual && own-usual >= buyGap
	if round.Buy == matchdata.Full {
		outOfStep = 2*own < usual && usual-own >= buyGap
	}
	s.BuyRounds++
	if outOfStep {
		s.OddBuys++
	}
	s.mark(RuleBuys, !outOfStep, at)
}
