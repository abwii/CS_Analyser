package strats

import (
	"context"
	"errors"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// rushSeconds is the latest a rush gets to the site.
	rushSeconds = 25
	// executeGrenades is how many grenades land around the entry of an execute.
	executeGrenades = 3
	// lurkDistance is how far from the others, in game units, a player is alone.
	lurkDistance = 1500
	// setupSeconds is how long the setup of the CT side is worth following.
	setupSeconds = 45
	// staySeconds is how long someone stays somewhere for it to be a step.
	staySeconds = 6
	maxMoves    = 6
)

// NewDraftHandler writes the strat a side played in a round, ready to be
// corrected and saved.
func NewDraftHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, query := r.Context(), r.URL.Query()
		demoID, demoErr := strconv.ParseInt(query.Get("demo"), 10, 64)
		number, roundErr := strconv.Atoi(query.Get("round"))
		side := query.Get("side")
		if demoErr != nil || roundErr != nil || (side != matchdata.T && side != matchdata.CT) {
			http.Error(w, "a demo, a round and a side are required", http.StatusBadRequest)
			return
		}
		strat, err := draftRound(ctx, pool, pathID(r, "id"), demoID, number, side)
		if errors.Is(err, errRoundNotFound) {
			http.Error(w, "round not found", http.StatusNotFound)
			return
		}
		if err != nil {
			fail(w, "failed to load the round", err)
			return
		}
		writeJSON(w, http.StatusOK, strat)
	}
}

var errRoundNotFound = errors.New("round not found")

func draftRound(ctx context.Context, pool *pgxpool.Pool, teamID, demoID int64, number int, side string) (Strat, error) {
	var visible bool
	if err := pool.QueryRow(ctx, "SELECT can_see_demo($1, $2)", demoID, access.FromContext(ctx).DemoFilter()).Scan(&visible); err != nil {
		return Strat{}, err
	}
	if !visible {
		return Strat{}, errRoundNotFound
	}
	data, err := matchdata.LoadDemo(ctx, pool, demoID)
	if err != nil {
		return Strat{}, err
	}
	index := slices.IndexFunc(data.Rounds, func(round *matchdata.Round) bool { return round.Number == number })
	if index < 0 {
		return Strat{}, errRoundNotFound
	}
	// Only players of the team get a role by name.
	rows, err := pool.Query(ctx, "SELECT steamid FROM team_members WHERE team_id = $1", teamID)
	if err != nil {
		return Strat{}, err
	}
	roster, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return Strat{}, err
	}
	strat := draft(data.Rounds[index], side, roster)
	strat.Source = &Source{strconv.FormatInt(demoID, 10), number}
	return strat, nil
}

func draft(round *matchdata.Round, side string, roster []int64) Strat {
	strat := Strat{MapName: round.MapName, Side: side, Type: TypeDefault, Buy: round.Buy, Name: "Default", Roles: []Role{}}
	if side != round.Side {
		strat.Buy = round.EnemyBuy
	}

	// Follow the round until the attack is in, or the setup is clear.
	end, stagedFrom, stagedTo := float64(setupSeconds), 10.0, 35.0
	var attack *matchdata.Attack
	if side == matchdata.T {
		end = 60
		if attack = round.Attack(); attack != nil {
			end, stagedFrom, stagedTo = attack.Entered+5, attack.Entered-15, attack.Entered-2
		}
	} else {
		strat.Name = "CT setup"
	}
	end = min(end, round.Duration)

	lurker := findLurker(round, side, attack)
	opener := firstToFight(round, side, end)
	for _, player := range round.Players {
		if player.Side != side {
			continue
		}
		role := Role{Zone: round.ZoneBetween(player.SteamID, stagedFrom, stagedTo), Steps: steps(round, player.SteamID, end)}
		if slices.Contains(roster, player.SteamID) {
			role.PlayerID = strconv.FormatInt(player.SteamID, 10)
		}
		switch {
		case strings.Contains(player.PrimaryWeapon, "AWP"):
			role.Name = "AWP"
		case side == matchdata.CT && strings.HasPrefix(role.Zone, "Bombsite"):
			role.Name = "Anchor"
		case side == matchdata.CT:
			role.Name = "Rotation"
		case player.SteamID == lurker:
			role.Name = "Lurk"
		case player.SteamID == opener:
			role.Name = "Entry"
		case slices.ContainsFunc(role.Steps, func(step Step) bool { return step.Kind == "smoke" }):
			role.Name = "Support"
		default:
			role.Name = "Rifler"
		}
		strat.Roles = append(strat.Roles, role)
	}
	if len(strat.Roles) > maxRoles {
		strat.Roles = strat.Roles[:maxRoles]
	}
	if attack != nil {
		strat.Type = attackType(round, attack, strat.Roles)
		names := map[string]string{TypeDefault: "default", TypeExecute: "execute", TypeSplit: "split", TypeRush: "rush"}
		strat.Name = attack.Site + " " + names[strat.Type]
	}
	return strat
}

func attackType(round *matchdata.Round, attack *matchdata.Attack, roles []Role) string {
	if attack.Entered <= rushSeconds {
		return TypeRush
	}
	// Two groups of at least two that reach the site make a split.
	groups := map[string]int{}
	for _, role := range roles {
		if slices.ContainsFunc(role.Steps, func(step Step) bool { return step.Kind == Move && step.Place == "Bombsite"+attack.Site }) {
			groups[role.Zone]++
		}
	}
	pairs := 0
	for zone, players := range groups {
		if zone != "" && players >= 2 {
			pairs++
		}
	}
	if pairs >= 2 {
		return TypeSplit
	}
	grenades := 0
	for _, grenade := range round.Grenades {
		if grenade.Side == matchdata.T && grenade.Landed != nil &&
			grenade.Landed.Seconds >= attack.Entered-12 && grenade.Landed.Seconds <= attack.Entered+3 {
			grenades++
		}
	}
	if grenades >= executeGrenades {
		return TypeExecute
	}
	return TypeDefault
}

// findLurker returns the attacker who was far from all the others when the
// attack went in, 0 when they were together.
func findLurker(round *matchdata.Round, side string, attack *matchdata.Attack) int64 {
	if side != matchdata.T || attack == nil {
		return 0
	}
	positions := map[int64]matchdata.Point{}
	for _, player := range round.Players {
		if at, ok := round.PositionAt(player.SteamID, attack.Entered); ok && player.Side == side {
			positions[player.SteamID] = at.Point
		}
	}
	var lurker int64
	farthest := float64(lurkDistance)
	for steamID, at := range positions {
		closest := math.Inf(1)
		for other, point := range positions {
			if other != steamID {
				closest = min(closest, matchdata.Distance(at, point))
			}
		}
		if closest > farthest && !math.IsInf(closest, 1) {
			lurker, farthest = steamID, closest
		}
	}
	return lurker
}

// firstToFight returns the first player of a side in a duel, 0 without one.
func firstToFight(round *matchdata.Round, side string, end float64) int64 {
	for _, kill := range round.Kills {
		if kill.Seconds > end {
			break
		}
		if !kill.IsDuel() {
			continue
		}
		if kill.Victim.Side == side {
			return kill.Victim.SteamID
		}
		return kill.Attacker.SteamID
	}
	return 0
}

// steps lists where a player stood long enough to matter, and what they threw.
func steps(round *matchdata.Round, steamID int64, end float64) []Step {
	moves := []Step{}
	track := round.Tracks[steamID]
	for i := 0; i < len(track); {
		j := i
		for j < len(track) && track[j].Callout == track[i].Callout && track[j].Seconds <= end {
			j++
		}
		if j == i {
			break
		}
		stay := track[j-1].Seconds - track[i].Seconds
		isLast := j == len(track) || track[j].Seconds > end
		isSpawn := strings.HasSuffix(track[i].Callout, "Spawn") && i == 0
		if track[i].Callout != "" && !isSpawn && (stay >= staySeconds || isLast) {
			moves = append(moves, Step{Seconds: math.Round(track[i].Seconds), Kind: Move, Place: track[i].Callout})
		}
		i = j
	}
	moves = slices.CompactFunc(moves, func(a, b Step) bool { return a.Place == b.Place })
	if len(moves) > maxMoves {
		moves = moves[len(moves)-maxMoves:]
	}

	all := moves
	for _, grenade := range round.Grenades {
		if grenade.SteamID != steamID || grenade.Thrown == nil || grenade.Landed == nil || grenade.Thrown.Seconds > end ||
			grenade.Landed.Callout == "" || len(all) == maxSteps {
			continue
		}
		step := Step{
			Seconds: math.Round(grenade.Thrown.Seconds), Kind: grenade.Kind, Place: grenade.Landed.Callout,
			From: point(grenade.Thrown.Point), To: point(grenade.Landed.Point), Throw: grenade.Throw,
		}
		if grenade.Throw != nil {
			// Not rounded: a few units are enough to miss.
			from := Point(grenade.From)
			step.From = &from
		}
		all = append(all, step)
	}
	sortSteps(all)
	return all
}

func point(p matchdata.Point) *Point {
	return &Point{math.Round(p.X), math.Round(p.Y), math.Round(p.Z)}
}
