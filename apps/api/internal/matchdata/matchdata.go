// Package matchdata loads the rounds a team played with everything recorded
// in them. The analyses built on top only have to count.
package matchdata

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
)

const (
	T  = "t"
	CT = "ct"
)

// Buys, from the poorest round to the richest.
const (
	Pistol = "pistol"
	Eco    = "eco"
	Force  = "force"
	Full   = "full"
)

// Round is a round seen from one of the two teams. Seconds always count from
// the end of the freeze time.
type Round struct {
	DemoID    int64
	Number    int
	MapName   string
	MatchType string
	PlayedAt  time.Time
	// Side is the one the team played on.
	Side     string
	Buy      string
	EnemyBuy string
	Won      bool
	// EndReason is empty when the demo does not tell.
	EndReason string
	Duration  float64
	// Site is where the bomb was planted, empty without a plant.
	Site    string
	Planted *float64
	Defused *float64

	Players  []Player
	Kills    []Kill
	Grenades []Grenade
	// Tracks holds the positions of each player while alive, about every two
	// seconds.
	Tracks map[int64][]Sample
}

type Player struct {
	SteamID       int64
	Side          string
	Equipment     int
	Money         int
	PrimaryWeapon string
	// UnusedUtility is the price of the grenades held when dying, nil for a
	// survivor.
	UnusedUtility *int
	// Aim is nil when the demo does not tell.
	Aim *Aim
}

// Aim counts, for a round, the bursts shot with a rifle and those whose first
// bullet was shot standing still.
type Aim struct{ Bursts, StillBursts int }

type Point struct{ X, Y, Z float64 }

type Sample struct {
	Seconds float64
	Point
	Callout string
}

// Fighter is a player involved in a kill.
type Fighter struct {
	SteamID int64
	Side    string
	// At is nil when the demo does not tell where the player stood.
	At      *Point
	Callout string
}

type Kill struct {
	Seconds  float64
	Weapon   string
	Headshot bool
	// Attacker is nil for a fall or the bomb.
	Attacker *Fighter
	Victim   Fighter
	// VictimWeapon is what the victim held, named like Weapon. Empty when the
	// demo was processed before it was recorded.
	VictimWeapon string
	AssisterID   *int64
	FlashAssist  bool
}

type Grenade struct {
	Kind    string
	SteamID int64
	Side    string
	// Thrown is nil when the grenade fell from the hand of a dying player,
	// and Landed when it never went off.
	Thrown *Sample
	Landed *Sample
	// Throw is nil when the demo was processed before throws were recorded.
	Throw  *Throw
	From   Point
	Damage int
	Blinds []Blind
}

// Styles of a throw.
const (
	Stand   = "stand"
	Run     = "run"
	Jump    = "jump"
	RunJump = "run_jump"
)

// Throw is how to throw a grenade again.
type Throw struct {
	Style string `json:"style"`
	// Strength is "full" for the left button, "medium" for both and "light" for
	// the right one. Empty when the grenade was not seen flying.
	Strength string `json:"strength"`
	Crouched bool   `json:"crouched"`
	// Steady is set when the player stood still where the throw starts.
	Steady bool    `json:"steady"`
	Pitch  float64 `json:"pitch"`
	Yaw    float64 `json:"yaw"`
}

type Blind struct {
	SteamID int64
	Seconds float64
	Enemy   bool
}

// Filter picks the rounds to load.
type Filter struct {
	TeamID int64
	// MapName is empty for every map.
	MapName string
	demofilter.Filter
	// Viewer is the second argument of can_see_demo.
	Viewer *int64
	// DemoID is 0 for every demo.
	DemoID int64
	// Before is zero for demos of any date.
	Before time.Time
}

// Dataset is what Load returns.
type Dataset struct {
	Rounds []*Round
	// Names are the latest known names of every player seen.
	Names map[int64]string
}

// Demos counts the matches the rounds come from.
func (d Dataset) Demos() int {
	seen := map[int64]bool{}
	for _, round := range d.Rounds {
		seen[round.DemoID] = true
	}
	return len(seen)
}

type roundKey struct {
	demoID int64
	number int
}

// Load returns the rounds of a team, oldest match first. The rounds whose
// sides are unknown are left out.
func Load(ctx context.Context, pool *pgxpool.Pool, filter Filter) (Dataset, error) {
	var before *time.Time
	if !filter.Before.IsZero() {
		before = &filter.Before
	}
	return load(
		ctx, pool, everything,
		`SELECT r.t_team_number = a.team_number, `+roundColumns+`
		FROM team_demos($1, $2, $3, $4, $5, $6, $7, $8) a
		JOIN demos d ON d.id = a.demo_id
		JOIN demo_rounds r ON r.demo_id = d.id
		WHERE r.t_team_number IS NOT NULL AND ($9 = 0 OR d.id = $9)
		ORDER BY d.played_at, d.id, a.team_number, r.round`,
		filter.TeamID, filter.Viewer, filter.Types, filter.MapName, filter.SeasonID, filter.Since, before, filter.Latest, filter.DemoID,
	)
}

// LoadDemo returns every round of a demo, whoever played it, seen from the T
// side.
func LoadDemo(ctx context.Context, pool *pgxpool.Pool, demoID int64) (Dataset, error) {
	return load(
		ctx, pool, everything,
		`SELECT true, `+roundColumns+` FROM demos d JOIN demo_rounds r ON r.demo_id = d.id WHERE d.id = $1 ORDER BY r.round`,
		demoID,
	)
}

// PlayerFilter picks the latest demos of a player.
type PlayerFilter struct {
	SteamID int64
	Matches int
	// Types is empty for every type of match.
	Types []string
	// SeasonID is nil for any season.
	SeasonID *int64
	// Viewer is the second argument of can_see_demo.
	Viewer *int64
	// NoTracks leaves out where the players were, which is most of the data.
	NoTracks bool
}

// LoadPlayer returns the rounds of the latest demos of a player, oldest match
// first, seen from their side.
func LoadPlayer(ctx context.Context, pool *pgxpool.Pool, filter PlayerFilter) (Dataset, error) {
	loaders := everything
	if filter.NoTracks {
		loaders = []loader{loadPlayers, loadKills, loadGrenades}
	}
	types := filter.Types
	if types == nil {
		types = []string{}
	}
	return load(
		ctx, pool, loaders,
		`SELECT p.team = 'attack', `+roundColumns+`
		FROM (
			SELECT * FROM demos
			WHERE id IN (SELECT demo_id FROM player_stats WHERE steamid = $1) AND can_see_demo(id, $3)
				AND ($4::bigint IS NULL OR id IN (SELECT demo_id FROM demo_seasons WHERE season_id = $4))
				AND (cardinality($5::text[]) = 0 OR match_type = ANY($5))
			ORDER BY played_at DESC, id DESC LIMIT $2
		) d
		JOIN demo_rounds r ON r.demo_id = d.id
		JOIN demo_player_rounds p ON p.demo_id = d.id AND p.round = r.round AND p.steamid = $1
		ORDER BY d.played_at, d.id, r.round`,
		filter.SteamID, filter.Matches, filter.Viewer, filter.SeasonID, types,
	)
}

const roundColumns = `d.id, r.round, coalesce(d.map_name, ''), d.match_type, d.played_at,
	coalesce(r.t_buy, ''), coalesce(r.ct_buy, ''), coalesce(r.winner, ''), coalesce(r.end_reason, ''),
	r.duration_seconds, coalesce(r.bomb_site, ''), r.bomb_planted_seconds, r.bomb_defused_seconds`

type loader func(context.Context, *pgxpool.Pool, []int64, map[roundKey][]*Round) error

var everything = []loader{loadPlayers, loadKills, loadGrenades, loadTracks}

func load(ctx context.Context, pool *pgxpool.Pool, loaders []loader, query string, args ...any) (Dataset, error) {
	data := Dataset{Rounds: []*Round{}, Names: map[int64]string{}}
	rows, err := pool.Query(ctx, query, args...)
	if err != nil {
		return data, err
	}
	index := map[roundKey][]*Round{}
	demoIDs := []int64{}
	var (
		round             Round
		asT               bool
		tBuy, ctBuy, wins string
	)
	_, err = pgx.ForEachRow(rows, []any{
		&asT, &round.DemoID, &round.Number, &round.MapName, &round.MatchType, &round.PlayedAt, &tBuy, &ctBuy, &wins,
		&round.EndReason, &round.Duration, &round.Site, &round.Planted, &round.Defused,
	}, func() error {
		loaded := round
		loaded.Tracks = map[int64][]Sample{}
		loaded.Side, loaded.Buy, loaded.EnemyBuy, loaded.Won = CT, ctBuy, tBuy, wins == "defense"
		if asT {
			loaded.Side, loaded.Buy, loaded.EnemyBuy, loaded.Won = T, tBuy, ctBuy, wins == "attack"
		}
		data.Rounds = append(data.Rounds, &loaded)
		key := roundKey{loaded.DemoID, loaded.Number}
		index[key] = append(index[key], &loaded)
		if len(demoIDs) == 0 || demoIDs[len(demoIDs)-1] != loaded.DemoID {
			demoIDs = append(demoIDs, loaded.DemoID)
		}
		return nil
	})
	if err != nil || len(demoIDs) == 0 {
		return data, err
	}

	for _, load := range loaders {
		if err := load(ctx, pool, demoIDs, index); err != nil {
			return data, err
		}
	}
	return data, loadNames(ctx, pool, demoIDs, data.Names)
}

func side(team string) string {
	if team == "attack" {
		return T
	}
	return CT
}

func loadPlayers(ctx context.Context, pool *pgxpool.Pool, demoIDs []int64, index map[roundKey][]*Round) error {
	rows, err := pool.Query(
		ctx,
		`SELECT demo_id, round, steamid, team, equipment, money, coalesce(primary_weapon, ''), unused_utility,
			bursts IS NOT NULL, coalesce(bursts, 0), coalesce(still_bursts, 0)
		FROM demo_player_rounds WHERE demo_id = ANY($1) ORDER BY demo_id, round, steamid`,
		demoIDs,
	)
	if err != nil {
		return err
	}
	var (
		key    roundKey
		player Player
		team   string
		aim    Aim
		aimed  bool
	)
	_, err = pgx.ForEachRow(rows, []any{
		&key.demoID, &key.number, &player.SteamID, &team, &player.Equipment, &player.Money, &player.PrimaryWeapon, &player.UnusedUtility,
		&aimed, &aim.Bursts, &aim.StillBursts,
	}, func() error {
		player.Aim = nil
		if aimed {
			known := aim
			player.Aim = &known
		}
		player.Side = side(team)
		for _, round := range index[key] {
			round.Players = append(round.Players, player)
		}
		return nil
	})
	return err
}

func loadKills(ctx context.Context, pool *pgxpool.Pool, demoIDs []int64, index map[roundKey][]*Round) error {
	rows, err := pool.Query(
		ctx,
		`SELECT demo_id, round, seconds, coalesce(weapon, ''), headshot, assister_steamid, flash_assist,
			attacker_steamid, coalesce(attacker_team, ''), attacker_x, attacker_y, attacker_z, coalesce(attacker_callout, ''),
			victim_steamid, victim_team, victim_x, victim_y, victim_z, coalesce(victim_callout, ''), coalesce(victim_weapon, '')
		FROM demo_kills WHERE demo_id = ANY($1) ORDER BY demo_id, number`,
		demoIDs,
	)
	if err != nil {
		return err
	}
	var (
		key                        roundKey
		kill                       Kill
		attackerID                 *int64
		attacker                   Fighter
		attackerTeam, victimTeam   string
		attackerX, attackerY, attZ *float64
		victimX, victimY, victimZ  *float64
	)
	_, err = pgx.ForEachRow(rows, []any{
		&key.demoID, &key.number, &kill.Seconds, &kill.Weapon, &kill.Headshot, &kill.AssisterID, &kill.FlashAssist,
		&attackerID, &attackerTeam, &attackerX, &attackerY, &attZ, &attacker.Callout,
		&kill.Victim.SteamID, &victimTeam, &victimX, &victimY, &victimZ, &kill.Victim.Callout, &kill.VictimWeapon,
	}, func() error {
		loaded := kill
		loaded.Victim.Side, loaded.Victim.At = side(victimTeam), point(victimX, victimY, victimZ)
		if attackerID != nil {
			loaded.Attacker = &Fighter{SteamID: *attackerID, Side: side(attackerTeam), At: point(attackerX, attackerY, attZ), Callout: attacker.Callout}
		}
		for _, round := range index[key] {
			round.Kills = append(round.Kills, loaded)
		}
		return nil
	})
	return err
}

func point(x, y, z *float64) *Point {
	if x == nil || y == nil || z == nil {
		return nil
	}
	return &Point{*x, *y, *z}
}

func loadGrenades(ctx context.Context, pool *pgxpool.Pool, demoIDs []int64, index map[roundKey][]*Round) error {
	type grenadeKey struct {
		demoID int64
		number int
	}
	blinds := map[grenadeKey][]Blind{}
	rows, err := pool.Query(ctx, "SELECT demo_id, number, steamid, seconds, enemy FROM demo_grenade_blinds WHERE demo_id = ANY($1)", demoIDs)
	if err != nil {
		return err
	}
	var (
		id    grenadeKey
		blind Blind
	)
	if _, err = pgx.ForEachRow(rows, []any{&id.demoID, &id.number, &blind.SteamID, &blind.Seconds, &blind.Enemy}, func() error {
		blinds[id] = append(blinds[id], blind)
		return nil
	}); err != nil {
		return err
	}

	rows, err = pool.Query(
		ctx,
		`SELECT demo_id, number, round, kind, steamid, team, damage,
			thrown_seconds, thrown_x, thrown_y, thrown_z, coalesce(thrown_callout, ''),
			landed_seconds, landed_x, landed_y, landed_z, coalesce(landed_callout, ''),
			coalesce(throw_style, ''), coalesce(throw_strength, ''), coalesce(crouched, false), coalesce(steady, false),
			coalesce(pitch, 0), coalesce(yaw, 0), coalesce(from_x, 0), coalesce(from_y, 0), coalesce(from_z, 0)
		FROM demo_grenades WHERE demo_id = ANY($1) ORDER BY demo_id, number`,
		demoIDs,
	)
	if err != nil {
		return err
	}
	var (
		number                       int
		grenade                      Grenade
		team                         string
		thrownAt, thrownX, thrownY   *float64
		thrownZ                      *float64
		landedAt, landedX, landedY   *float64
		landedZ                      *float64
		thrownCallout, landedCallout string
		throw                        Throw
	)
	_, err = pgx.ForEachRow(rows, []any{
		&id.demoID, &id.number, &number, &grenade.Kind, &grenade.SteamID, &team, &grenade.Damage,
		&thrownAt, &thrownX, &thrownY, &thrownZ, &thrownCallout,
		&landedAt, &landedX, &landedY, &landedZ, &landedCallout,
		&throw.Style, &throw.Strength, &throw.Crouched, &throw.Steady, &throw.Pitch, &throw.Yaw, &grenade.From.X, &grenade.From.Y, &grenade.From.Z,
	}, func() error {
		loaded := grenade
		if throw.Style != "" {
			known := throw
			loaded.Throw = &known
		}
		loaded.Side = side(team)
		loaded.Thrown = sample(thrownAt, point(thrownX, thrownY, thrownZ), thrownCallout)
		loaded.Landed = sample(landedAt, point(landedX, landedY, landedZ), landedCallout)
		loaded.Blinds = blinds[id]
		for _, round := range index[roundKey{id.demoID, number}] {
			round.Grenades = append(round.Grenades, loaded)
		}
		return nil
	})
	return err
}

func sample(seconds *float64, at *Point, callout string) *Sample {
	if seconds == nil || at == nil {
		return nil
	}
	return &Sample{Seconds: *seconds, Point: *at, Callout: callout}
}

func loadTracks(ctx context.Context, pool *pgxpool.Pool, demoIDs []int64, index map[roundKey][]*Round) error {
	rows, err := pool.Query(
		ctx,
		`SELECT demo_id, round, steamid, round_seconds, x, y, z, coalesce(callout, '')
		FROM player_positions WHERE demo_id = ANY($1) AND round_seconds IS NOT NULL ORDER BY demo_id, round, steamid, tick`,
		demoIDs,
	)
	if err != nil {
		return err
	}
	var (
		key     roundKey
		steamID int64
		s       Sample
	)
	_, err = pgx.ForEachRow(rows, []any{&key.demoID, &key.number, &steamID, &s.Seconds, &s.X, &s.Y, &s.Z, &s.Callout}, func() error {
		for _, round := range index[key] {
			round.Tracks[steamID] = append(round.Tracks[steamID], s)
		}
		return nil
	})
	return err
}

func loadNames(ctx context.Context, pool *pgxpool.Pool, demoIDs []int64, names map[int64]string) error {
	rows, err := pool.Query(
		ctx,
		`SELECT (p.value ->> 'steamid')::bigint, p.value ->> 'name'
		FROM demos d CROSS JOIN LATERAL jsonb_array_elements(d.players) AS p (value)
		WHERE d.id = ANY($1) ORDER BY d.played_at, d.id`,
		demoIDs,
	)
	if err != nil {
		return err
	}
	var (
		steamID int64
		name    string
	)
	_, err = pgx.ForEachRow(rows, []any{&steamID, &name}, func() error {
		names[steamID] = name
		return nil
	})
	return err
}
