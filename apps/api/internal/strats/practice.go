package strats

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	placeKey   = "n"
	rethrowKey = "h"
)

// grenadeKeys are letters most players have nothing on.
var grenadeKeys = []string{"j", "l", "o", "p", "i", "u", "k"}

// rules turn a local server into one to practise on.
var rules = []string{
	"sv_cheats 1", "bot_kick", "mp_limitteams 0", "mp_autoteambalance 0", "mp_freezetime 0", "mp_roundtime 60", "mp_roundtime_defuse 60",
	"mp_buy_anywhere 1", "mp_buytime 60000", "mp_maxmoney 65535", "mp_startmoney 65535", "mp_respawn_on_death_t 1", "mp_respawn_on_death_ct 1",
	"ammo_grenade_limit_total 5", "sv_infinite_ammo 1", "sv_grenade_trajectory_prac_pipreview 1", "sv_grenade_trajectory_prac_trailtime 8",
	"mp_warmup_end", "mp_restartgame 1",
}

// items are what gives a grenade and what takes it in hand.
var items = map[string][2]string{
	"smoke": {"weapon_smokegrenade", "slot8"}, "flash": {"weapon_flashbang", "slot7"}, "he": {"weapon_hegrenade", "slot6"},
	"molotov": {"weapon_molotov", "slot10"},
}

var howToThrow = map[string]string{
	matchdata.Stand: "standing", matchdata.Run: "while running", matchdata.Jump: "with a jump", matchdata.RunJump: "running, with a jump",
	"full": "left click", "medium": "both clicks", "light": "right click",
}

// Practice is a strat ready to be repeated on a local server.
type Practice struct {
	// Command loads the file once it is in the cfg folder of the game.
	Command    string         `json:"command"`
	FileName   string         `json:"fileName"`
	File       string         `json:"file"`
	PlaceKey   string         `json:"placeKey"`
	RethrowKey string         `json:"rethrowKey"`
	Roles      []PracticeRole `json:"roles"`
}

type PracticeRole struct {
	// Command gives the keys to the player.
	Command string `json:"command"`
	Name    string `json:"name"`
	// Place is empty when no demo shows where it is.
	Place    string            `json:"place"`
	Grenades []PracticeGrenade `json:"grenades"`
}

type PracticeGrenade struct {
	// Key is empty when nobody knows where to throw it from, or when every key is taken.
	Key   string `json:"key"`
	Kind  string `json:"kind"`
	Place string `json:"place"`
	How   string `json:"how"`
}

// NewPracticeHandler writes the configuration file of a strat.
func NewPracticeHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		strat := Strat{ID: r.PathValue("stratId")}
		err := pool.QueryRow(
			r.Context(), "SELECT map_name, side, name, roles FROM strats WHERE id = $1 AND team_id = $2", pathID(r, "stratId"), pathID(r, "id"),
		).Scan(&strat.MapName, &strat.Side, &strat.Name, &strat.Roles)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "strat not found", http.StatusNotFound)
			return
		}
		var spots map[string]Point
		if err == nil {
			spots, err = loadSpots(r.Context(), pool, strat)
		}
		if err != nil {
			fail(w, "failed to write the practice file", err)
			return
		}
		writeJSON(w, http.StatusOK, practice(strat, spots))
	}
}

// startOf is where a role waits: its zone, or the first place it goes to.
func startOf(role Role) string {
	if role.Zone != "" {
		return role.Zone
	}
	if index := slices.IndexFunc(role.Steps, func(step Step) bool { return step.Kind == Move }); index >= 0 {
		return role.Steps[index].Place
	}
	return ""
}

// loadSpots finds where to stand in each zone of a strat. It is where someone
// stood in a demo, so that nobody ends up in a wall.
func loadSpots(ctx context.Context, pool *pgxpool.Pool, strat Strat) (map[string]Point, error) {
	zones := []string{}
	for _, role := range strat.Roles {
		if zone := startOf(role); zone != "" {
			zones = append(zones, zone)
		}
	}
	rows, err := pool.Query(
		ctx,
		`WITH stood AS (
			SELECT p.callout, p.x, p.y, p.z, avg(p.x) OVER zone AS mean_x, avg(p.y) OVER zone AS mean_y, avg(p.z) OVER zone AS mean_z
			FROM player_positions p
			WHERE p.demo_id IN (SELECT id FROM demos WHERE map_name = $1 AND can_see_demo(id, $2) ORDER BY played_at DESC, id DESC LIMIT 20)
				AND p.callout = ANY($3) AND p.team = $4
			WINDOW zone AS (PARTITION BY p.callout)
		)
		SELECT DISTINCT ON (callout) callout, x, y, z FROM stood
		ORDER BY callout, (x - mean_x) ^ 2 + (y - mean_y) ^ 2 + (z - mean_z) ^ 2`,
		strat.MapName, access.FromContext(ctx).DemoFilter(), zones, map[string]string{matchdata.T: "attack", matchdata.CT: "defense"}[strat.Side],
	)
	if err != nil {
		return nil, err
	}
	var (
		spots = map[string]Point{}
		zone  string
		spot  Point
	)
	_, err = pgx.ForEachRow(rows, []any{&zone, &spot.X, &spot.Y, &spot.Z}, func() error {
		spots[zone] = spot
		return nil
	})
	return spots, err
}

func practice(strat Strat, spots map[string]Point) Practice {
	name := "strat_" + strat.ID
	result := Practice{Command: "exec " + name, FileName: name + ".cfg", PlaceKey: placeKey, RethrowKey: rethrowKey, Roles: []PracticeRole{}}
	lines := []string{"// " + plain(strat.Name) + ", " + plain(strat.MapName), "", "// Rules, for whoever hosts the server."}
	lines = append(lines, rules...)
	lines = append(lines, "", `alias none "echo Nothing on this key for your role"`)

	for i, role := range strat.Roles {
		command := fmt.Sprintf("role%d", i+1)
		written := PracticeRole{Command: command, Name: plain(role.Name), Grenades: []PracticeGrenade{}}
		if written.Name == "" {
			written.Name = fmt.Sprintf("Player %d", i+1)
		}
		lines = append(lines, "", "// "+written.Name)
		keys := []string{"alias place none"}
		if spot, ok := spots[startOf(role)]; ok {
			written.Place = startOf(role)
			lines = append(lines, alias(command+"_place", setpos(spot), "echo Your place: "+plain(written.Place)))
			keys[0] = "alias place " + command + "_place"
		}
		for _, step := range role.Steps {
			if step.Kind == Move {
				continue
			}
			grenade := PracticeGrenade{Kind: step.Kind, Place: step.Place, How: how(step)}
			count := len(keys) - 1
			if step.From != nil && count < len(grenadeKeys) {
				grenade.Key = grenadeKeys[count]
				lines = append(lines, throwAlias(fmt.Sprintf("%s_%d", command, count+1), strat.Side, step))
				keys = append(keys, fmt.Sprintf("alias nade%d %s_%d", count+1, command, count+1))
			}
			written.Grenades = append(written.Grenades, grenade)
		}
		for count := len(keys); count <= len(grenadeKeys); count++ {
			keys = append(keys, fmt.Sprintf("alias nade%d none", count))
		}
		lines = append(lines, alias(command, append(keys, "echo You play "+written.Name)...))
		result.Roles = append(result.Roles, written)
	}

	lines = append(lines, "", "// Keys. They change with the role.", "alias place none", "bind "+placeKey+" place", "bind "+rethrowKey+" sv_rethrow_last_grenade")
	for i, key := range grenadeKeys {
		lines = append(lines, fmt.Sprintf("alias nade%d none", i+1), fmt.Sprintf("bind %s nade%d", key, i+1))
	}
	lines = append(lines, "")
	for _, role := range result.Roles {
		lines = append(lines, "echo Type "+role.Command+" to play "+role.Name)
	}
	result.File = strings.Join(lines, "\r\n") + "\r\n"
	return result
}

func throwAlias(name, side string, step Step) string {
	commands := []string{setpos(*step.From)}
	if step.Throw != nil {
		commands = append(commands, fmt.Sprintf("setang %s %s 0", number(step.Throw.Pitch), number(step.Throw.Yaw)))
	}
	item := items[step.Kind]
	if step.Kind == "molotov" && side == matchdata.CT {
		item[0] = "weapon_incgrenade"
	}
	commands = append(commands, "give "+item[0], item[1], strings.TrimSpace("echo "+plain(step.Kind+" "+step.Place+" "+how(step))))
	return alias(name, commands...)
}

func how(step Step) string {
	if step.Throw == nil {
		return ""
	}
	words := []string{howToThrow[step.Throw.Style], howToThrow[step.Throw.Strength]}
	if step.Throw.Crouched {
		words = append(words, "crouched")
	}
	return strings.Join(slices.DeleteFunc(words, func(word string) bool { return word == "" }), ", ")
}

func alias(name string, commands ...string) string {
	return "alias " + name + ` "` + strings.Join(commands, "; ") + `"`
}

func setpos(p Point) string {
	return fmt.Sprintf("setpos %s %s %s", number(p.X), number(p.Y), number(p.Z))
}

func number(value float64) string {
	return strconv.FormatFloat(value, 'f', 2, 64)
}

// plain keeps what cannot end a command or start another one: names are typed
// by people, and the file runs on the computers of their teammates.
func plain(text string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || strings.ContainsRune("-_.,:'()", r) {
			return r
		}
		return ' '
	}, text)), " ")
}
