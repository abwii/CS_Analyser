package matchdata

import "math"

// TradeSeconds is how long a kill can be answered and still count as a trade.
const TradeSeconds = 5

// Opponent returns the other side.
func Opponent(side string) string {
	if side == T {
		return CT
	}
	return T
}

// IsDuel tells a kill of an enemy from a fall, the bomb or a teammate.
func (k Kill) IsDuel() bool {
	return k.Attacker != nil && k.Attacker.Side != k.Victim.Side
}

// Trade returns how long a teammate of the victim took to kill the attacker.
func (r *Round) Trade(death Kill) (seconds float64, ok bool) {
	if !death.IsDuel() {
		return 0, false
	}
	for _, kill := range r.Kills {
		delay := kill.Seconds - death.Seconds
		if delay >= 0 && delay <= TradeSeconds && kill.IsDuel() &&
			kill.Victim.SteamID == death.Attacker.SteamID && kill.Attacker.SteamID != death.Victim.SteamID {
			return delay, true
		}
	}
	return 0, false
}

// Alive counts the players of a side still alive right after an instant.
func (r *Round) Alive(side string, seconds float64) int {
	alive := 0
	for _, player := range r.Players {
		if player.Side == side {
			alive++
		}
	}
	for _, kill := range r.Kills {
		if kill.Victim.Side == side && kill.Seconds <= seconds {
			alive--
		}
	}
	return alive
}

// DiedAt returns when a player died, or false for a survivor.
func (r *Round) DiedAt(steamID int64) (float64, bool) {
	for _, kill := range r.Kills {
		if kill.Victim.SteamID == steamID {
			return kill.Seconds, true
		}
	}
	return 0, false
}

// PositionAt returns the known position of a player closest in time, at most
// two seconds away.
func (r *Round) PositionAt(steamID int64, seconds float64) (Sample, bool) {
	const maxGap = 2
	var closest Sample
	gap := math.Inf(1)
	for _, sample := range r.Tracks[steamID] {
		if distance := math.Abs(sample.Seconds - seconds); distance < gap {
			closest, gap = sample, distance
		}
	}
	return closest, gap <= maxGap
}

// ClosestTeammate returns who stood closest to a player who died, among the
// teammates still alive.
func (r *Round) ClosestTeammate(death Kill) (steamID int64, distance float64, ok bool) {
	if death.Victim.At == nil {
		return 0, 0, false
	}
	distance = math.Inf(1)
	for _, player := range r.Players {
		if player.Side != death.Victim.Side || player.SteamID == death.Victim.SteamID {
			continue
		}
		if died, dead := r.DiedAt(player.SteamID); dead && died <= death.Seconds {
			continue
		}
		at, known := r.PositionAt(player.SteamID, death.Seconds)
		if gap := Distance(at.Point, *death.Victim.At); known && gap < distance {
			steamID, distance, ok = player.SteamID, gap, true
		}
	}
	return steamID, distance, ok
}

// Distance is in game units, about 40 to the metre.
func Distance(a, b Point) float64 {
	return math.Sqrt((a.X-b.X)*(a.X-b.X) + (a.Y-b.Y)*(a.Y-b.Y) + (a.Z-b.Z)*(a.Z-b.Z))
}

// WonBy tells whether a side won, whichever one the round is seen from.
func (r *Round) WonBy(side string) bool {
	return r.Won == (side == r.Side)
}
