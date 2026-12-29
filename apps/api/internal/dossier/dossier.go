// Package dossier sums up how a team plays a map: where it attacks, how it
// defends, what it repeats and who does what.
package dossier

import (
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	// MinSample is the number of rounds under which nothing is concluded.
	MinSample = 5

	// Defenders are in place by then, and most attacks have not started.
	setupFrom, setupTo = 14.0, 24.0

	// Moves made earlier than this before an attack are not an answer to it.
	helpLead = 15.0

	// A grenade seen again in the same area this close in time is the same
	// habit.
	repeatWindow  = 8.0
	minRepeats    = 3
	maxRepeats    = 10
	maxSetupZones = 5
)

// Round is one of the rounds the figures come from. Figures name rounds by
// their position in the list of the dossier.
type Round struct {
	DemoID    string    `json:"demoId"`
	Round     int       `json:"round"`
	PlayedAt  time.Time `json:"playedAt"`
	MatchType string    `json:"matchType"`
	Side      string    `json:"side"`
	Buy       string    `json:"buy"`
	EnemyBuy  string    `json:"enemyBuy"`
	Won       bool      `json:"won"`
	Duration  float64   `json:"durationSeconds"`
}

// Share counts the rounds where something happened, out of those where it
// could have.
type Share struct {
	Rounds []int `json:"rounds"`
	Of     int   `json:"of"`
	// Percent is null under the minimum sample.
	Percent *int `json:"percent"`
}

// Timing sums up when something happened. Under the minimum sample, only the
// median is given: it is approximate, and a range would mean nothing.
type Timing struct {
	Rounds []int    `json:"rounds"`
	Early  *float64 `json:"earlySeconds"`
	Median *float64 `json:"medianSeconds"`
	Late   *float64 `json:"lateSeconds"`
}

type SiteAttack struct {
	Site  string `json:"site"`
	Share Share  `json:"share"`
	Won   Share  `json:"won"`
	// Entry is when several attackers are on the site.
	Entry Timing `json:"entry"`
	Plant Timing `json:"plant"`
}

type ZoneShare struct {
	Zone  string `json:"zone"`
	Share Share  `json:"share"`
}

// BuyPlan is what the team does with a given buy.
type BuyPlan struct {
	Buy    string `json:"buy"`
	Rounds []int  `json:"rounds"`
	Won    Share  `json:"won"`
	// Sites is empty on the CT side, and Zones on the T side.
	Sites []SiteAttack `json:"sites"`
	Zones []ZoneShare  `json:"zones"`
}

// Setup is where a player starts on the CT side when the team can buy
// everything.
type Setup struct {
	PlayerID string      `json:"playerId"`
	Name     string      `json:"name"`
	Rounds   []int       `json:"rounds"`
	Zones    []ZoneShare `json:"zones"`
}

// Rotation is the help that reaches a site under attack from players who
// started elsewhere.
type Rotation struct {
	Site string `json:"site"`
	// Helped counts the attacks where at least one such player came.
	Helped Share `json:"helped"`
	// Delay runs from the entry of the attackers, and is negative when the
	// defenders moved first.
	Delay Timing `json:"delay"`
}

// Habit is a grenade thrown again and again in the same area at the same
// moment.
type Habit struct {
	Side string `json:"side"`
	Kind string `json:"kind"`
	Zone string `json:"zone"`
	From string `json:"from"`
	// Earliest and Latest are when it was thrown.
	Earliest float64 `json:"earliestSeconds"`
	Latest   float64 `json:"latestSeconds"`
	Share    Share   `json:"share"`
	// Players are those who throw it, most often first.
	Players []string `json:"players"`
}

type PlayerProfile struct {
	PlayerID string `json:"playerId"`
	Name     string `json:"name"`
	Rounds   int    `json:"rounds"`
	AWPT     Share  `json:"awpT"`
	AWPCT    Share  `json:"awpCt"`
	// OpeningKills and OpeningDeaths are counted out of every round played.
	OpeningKills  Share `json:"openingKills"`
	OpeningDeaths Share `json:"openingDeaths"`
	LastAlive     Share `json:"lastAlive"`
	// ClutchesWon is counted out of the rounds spent last alive.
	ClutchesWon Share `json:"clutchesWon"`
}

type Dossier struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	MapName   string          `json:"mapName"`
	Matches   int             `json:"matches"`
	MinSample int             `json:"minSample"`
	Rounds    []Round         `json:"rounds"`
	T         []BuyPlan       `json:"t"`
	CT        []BuyPlan       `json:"ct"`
	Setups    []Setup         `json:"setups"`
	Rotations []Rotation      `json:"rotations"`
	Utility   []Habit         `json:"utility"`
	Players   []PlayerProfile `json:"players"`
}

var buys = []string{matchdata.Pistol, matchdata.Eco, matchdata.Force, matchdata.Full}

// Build expects the rounds of a single map.
func Build(data matchdata.Dataset) Dossier {
	d := Dossier{
		Matches:   data.Demos(),
		MinSample: MinSample,
		T:         []BuyPlan{},
		CT:        []BuyPlan{},
	}
	a := analyse(data)
	d.Rounds = References(data)
	for _, buy := range buys {
		if rounds := a.where(matchdata.T, buy); len(rounds) > 0 {
			d.T = append(d.T, BuyPlan{Buy: buy, Rounds: rounds, Won: a.won(rounds), Sites: a.sites(rounds), Zones: []ZoneShare{}})
		}
		if rounds := a.where(matchdata.CT, buy); len(rounds) > 0 {
			d.CT = append(d.CT, BuyPlan{Buy: buy, Rounds: rounds, Won: a.won(rounds), Sites: []SiteAttack{}, Zones: a.zones(rounds)})
		}
	}
	d.Setups = a.setups()
	d.Rotations = a.rotations()
	d.Utility = append(a.habits(matchdata.T), a.habits(matchdata.CT)...)
	d.Players = a.players()
	return d
}

type analysis struct {
	matchdata.Dataset
	// attacks are those of the T team of each round, whichever team it is.
	attacks []*matchdata.Attack
}

func analyse(data matchdata.Dataset) analysis {
	a := analysis{Dataset: data, attacks: make([]*matchdata.Attack, len(data.Rounds))}
	for i, round := range data.Rounds {
		a.attacks[i] = round.Attack()
	}
	return a
}

// References lists the rounds figures are counted on, in the same order.
func References(data matchdata.Dataset) []Round {
	rounds := make([]Round, 0, len(data.Rounds))
	for _, round := range data.Rounds {
		rounds = append(rounds, Round{
			DemoID: strconv.FormatInt(round.DemoID, 10), Round: round.Number, PlayedAt: round.PlayedAt, MatchType: round.MatchType,
			Side: round.Side, Buy: round.Buy, EnemyBuy: round.EnemyBuy, Won: round.Won, Duration: round.Duration,
		})
	}
	return rounds
}

// where lists the rounds played on a side, with a buy unless it is empty.
func (a analysis) where(side, buy string) []int {
	return a.pick(all(len(a.Rounds)), func(r *matchdata.Round) bool { return r.Side == side && (buy == "" || r.Buy == buy) })
}

func (a analysis) pick(rounds []int, keep func(*matchdata.Round) bool) []int {
	kept := []int{}
	for _, i := range rounds {
		if keep(a.Rounds[i]) {
			kept = append(kept, i)
		}
	}
	return kept
}

func (a analysis) won(rounds []int) Share {
	return NewShare(a.pick(rounds, func(r *matchdata.Round) bool { return r.Won }), len(rounds))
}

func (a analysis) sites(rounds []int) []SiteAttack {
	sites := []SiteAttack{}
	for _, site := range []string{"A", "B"} {
		attacked, planted := []int{}, []int{}
		entries, plants := []float64{}, []float64{}
		for _, i := range rounds {
			if attack := a.attacks[i]; attack != nil && attack.Site == site {
				attacked = append(attacked, i)
				entries = append(entries, attack.Entered)
				if at := a.Rounds[i].Planted; at != nil {
					planted = append(planted, i)
					plants = append(plants, *at)
				}
			}
		}
		if len(attacked) > 0 {
			sites = append(sites, SiteAttack{
				Site: site, Share: NewShare(attacked, len(rounds)), Won: a.won(attacked),
				Entry: NewTiming(attacked, entries), Plant: NewTiming(planted, plants),
			})
		}
	}
	sort.SliceStable(sites, func(i, j int) bool { return len(sites[i].Share.Rounds) > len(sites[j].Share.Rounds) })
	return sites
}

// zones tells which areas are held at the start of the rounds, by anyone.
func (a analysis) zones(rounds []int) []ZoneShare {
	held := map[string][]int{}
	for _, i := range rounds {
		seen := map[string]bool{}
		for _, player := range a.Rounds[i].OwnPlayers() {
			if zone := setupZone(a.Rounds[i], player.SteamID); zone != "" && !seen[zone] {
				seen[zone] = true
				held[zone] = append(held[zone], i)
			}
		}
	}
	return topZones(held, len(rounds))
}

func setupZone(round *matchdata.Round, steamID int64) string {
	return round.ZoneBetween(steamID, setupFrom, setupTo)
}

func topZones(held map[string][]int, of int) []ZoneShare {
	zones := make([]ZoneShare, 0, len(held))
	for zone, rounds := range held {
		zones = append(zones, ZoneShare{zone, NewShare(rounds, of)})
	}
	sort.Slice(zones, func(i, j int) bool {
		if a, b := len(zones[i].Share.Rounds), len(zones[j].Share.Rounds); a != b {
			return a > b
		}
		return zones[i].Zone < zones[j].Zone
	})
	return zones[:min(len(zones), maxSetupZones)]
}

// setups lists the players most predictable first. A player seen in too few
// rounds comes last.
func (a analysis) setups() []Setup {
	rounds := map[int64][]int{}
	held := map[int64]map[string][]int{}
	for _, i := range a.where(matchdata.CT, matchdata.Full) {
		for _, player := range a.Rounds[i].OwnPlayers() {
			zone := setupZone(a.Rounds[i], player.SteamID)
			if zone == "" {
				continue
			}
			if held[player.SteamID] == nil {
				held[player.SteamID] = map[string][]int{}
			}
			rounds[player.SteamID] = append(rounds[player.SteamID], i)
			held[player.SteamID][zone] = append(held[player.SteamID][zone], i)
		}
	}
	setups := make([]Setup, 0, len(rounds))
	for steamID, played := range rounds {
		setups = append(setups, Setup{
			PlayerID: id(steamID), Name: a.Names[steamID], Rounds: played, Zones: topZones(held[steamID], len(played)),
		})
	}
	percent := func(s Setup) int {
		if p := s.Zones[0].Share.Percent; p != nil {
			return *p
		}
		return -1
	}
	sort.Slice(setups, func(i, j int) bool {
		if a, b := percent(setups[i]), percent(setups[j]); a != b {
			return a > b
		}
		return setups[i].PlayerID < setups[j].PlayerID
	})
	return setups
}

func (a analysis) rotations() []Rotation {
	rotations := []Rotation{}
	for _, site := range []string{"A", "B"} {
		zone := "Bombsite" + site
		attacked, helped := []int{}, []int{}
		delays := []float64{}
		for _, i := range a.where(matchdata.CT, "") {
			attack := a.attacks[i]
			if attack == nil || attack.Site != site {
				continue
			}
			attacked = append(attacked, i)
			if at, came := firstHelp(a.Rounds[i], zone, attack.Entered-helpLead); came {
				helped = append(helped, i)
				delays = append(delays, at-attack.Entered)
			}
		}
		if len(attacked) > 0 {
			rotations = append(rotations, Rotation{Site: site, Helped: NewShare(helped, len(attacked)), Delay: NewTiming(helped, delays)})
		}
	}
	return rotations
}

// firstHelp is when a player who started away from a site first walked onto it
// after the given moment.
func firstHelp(round *matchdata.Round, zone string, after float64) (float64, bool) {
	first, came := math.Inf(1), false
	for _, player := range round.OwnPlayers() {
		start := setupZone(round, player.SteamID)
		if start == "" || start == zone {
			continue
		}
		inside := false
		for _, s := range round.Tracks[player.SteamID] {
			if s.Seconds > round.Duration {
				break
			}
			if s.Callout == zone && !inside && s.Seconds >= after {
				first, came = min(first, s.Seconds), true
				break
			}
			inside = s.Callout == zone
		}
	}
	return first, came
}

// habits finds the grenades of a side that land in the same area at the same
// moment in several rounds.
func (a analysis) habits(side string) []Habit {
	type throw struct {
		round   int
		seconds float64
		from    string
		steamID int64
	}
	type target struct{ kind, zone string }
	rounds := a.where(side, "")
	habits := []Habit{}
	if len(rounds) < MinSample {
		return habits
	}
	throws := map[target][]throw{}
	for _, i := range rounds {
		for _, g := range a.Rounds[i].Grenades {
			if g.Side == side && g.Thrown != nil && g.Landed != nil && g.Landed.Callout != "" {
				key := target{g.Kind, g.Landed.Callout}
				throws[key] = append(throws[key], throw{i, g.Thrown.Seconds, g.Thrown.Callout, g.SteamID})
			}
		}
	}

	for key, all := range throws {
		sort.Slice(all, func(i, j int) bool { return all[i].seconds < all[j].seconds })
		// Take the busiest window, then look again at what is left around it.
		for {
			from, to, best := 0, 0, 0
			for i := range all {
				seen := map[int]bool{}
				j := i
				for ; j < len(all) && all[j].seconds <= all[i].seconds+repeatWindow; j++ {
					seen[all[j].round] = true
				}
				if len(seen) > best {
					from, to, best = i, j, len(seen)
				}
			}
			if best < minRepeats {
				break
			}
			found := []int{}
			origins, players := map[string]int{}, map[string]int{}
			seen := map[int]bool{}
			for _, t := range all[from:to] {
				origins[t.from]++
				players[a.Names[t.steamID]]++
				if !seen[t.round] {
					seen[t.round] = true
					found = append(found, t.round)
				}
			}
			sort.Ints(found)
			habits = append(habits, Habit{
				Side: side, Kind: key.kind, Zone: key.zone, From: mostFrequent(origins)[0],
				Earliest: tenth(all[from].seconds), Latest: tenth(all[to-1].seconds),
				Share: NewShare(found, len(rounds)), Players: mostFrequent(players),
			})
			all = append(append([]throw{}, all[:from]...), all[to:]...)
		}
	}
	sort.Slice(habits, func(i, j int) bool {
		x, y := habits[i], habits[j]
		if a, b := len(x.Share.Rounds), len(y.Share.Rounds); a != b {
			return a > b
		}
		return strings.Join([]string{x.Kind, x.Zone, x.From}, " ") < strings.Join([]string{y.Kind, y.Zone, y.From}, " ")
	})
	return habits[:min(len(habits), maxRepeats)]
}

func (a analysis) players() []PlayerProfile {
	type tally struct {
		played, onT, onCT, awpT, awpCT, kills, deaths, last, clutches []int
	}
	tallies := map[int64]*tally{}
	for i, round := range a.Rounds {
		for _, player := range round.OwnPlayers() {
			t := tallies[player.SteamID]
			if t == nil {
				t = &tally{}
				tallies[player.SteamID] = t
			}
			t.played = append(t.played, i)
			played, awp := &t.onT, &t.awpT
			if round.Side == matchdata.CT {
				played, awp = &t.onCT, &t.awpCT
			}
			*played = append(*played, i)
			if player.PrimaryWeapon == "AWP" {
				*awp = append(*awp, i)
			}
		}
		if opening := round.OpeningKill(); opening != nil {
			if t := tallies[opening.Attacker.SteamID]; t != nil && opening.Attacker.Side == round.Side {
				t.kills = append(t.kills, i)
			}
			if t := tallies[opening.Victim.SteamID]; t != nil && opening.Victim.Side == round.Side {
				t.deaths = append(t.deaths, i)
			}
		}
		if last := round.LastAlive(round.Side); last != nil {
			t := tallies[last.SteamID]
			t.last = append(t.last, i)
			if round.Won {
				t.clutches = append(t.clutches, i)
			}
		}
	}

	profiles := make([]PlayerProfile, 0, len(tallies))
	for steamID, t := range tallies {
		profiles = append(profiles, PlayerProfile{
			PlayerID: id(steamID), Name: a.Names[steamID], Rounds: len(t.played),
			AWPT: NewShare(t.awpT, len(t.onT)), AWPCT: NewShare(t.awpCT, len(t.onCT)),
			OpeningKills: NewShare(t.kills, len(t.played)), OpeningDeaths: NewShare(t.deaths, len(t.played)),
			LastAlive: NewShare(t.last, len(t.played)), ClutchesWon: NewShare(t.clutches, len(t.last)),
		})
	}
	sort.Slice(profiles, func(i, j int) bool {
		if profiles[i].Rounds != profiles[j].Rounds {
			return profiles[i].Rounds > profiles[j].Rounds
		}
		return profiles[i].PlayerID < profiles[j].PlayerID
	})
	return profiles
}

// NewShare is a share with its percentage, null under the minimum sample.
func NewShare(rounds []int, of int) Share {
	s := Share{Rounds: append([]int{}, rounds...), Of: of}
	if of >= MinSample {
		percent := int(math.Round(float64(len(rounds)) / float64(of) * 100))
		s.Percent = &percent
	}
	return s
}

// NewTiming sums up the moments of some rounds.
func NewTiming(rounds []int, seconds []float64) Timing {
	t := Timing{Rounds: append([]int{}, rounds...)}
	if len(seconds) == 0 {
		return t
	}
	sorted := append([]float64{}, seconds...)
	sort.Float64s(sorted)
	at := func(quantile float64) *float64 {
		value := tenth(sorted[int(math.Round(quantile*float64(len(sorted)-1)))])
		return &value
	}
	t.Median = at(0.5)
	if len(seconds) >= MinSample {
		t.Early, t.Late = at(0.25), at(0.75)
	}
	return t
}

func tenth(seconds float64) float64 { return math.Round(seconds*10) / 10 }

// mostFrequent sorts the keys by count, then by name.
func mostFrequent(counts map[string]int) []string {
	keys := make([]string, 0, len(counts))
	for key := range counts {
		keys = append(keys, key)
	}
	sort.Slice(keys, func(i, j int) bool {
		if counts[keys[i]] != counts[keys[j]] {
			return counts[keys[i]] > counts[keys[j]]
		}
		return keys[i] < keys[j]
	})
	return keys
}

func all(n int) []int {
	indexes := make([]int, n)
	for i := range indexes {
		indexes[i] = i
	}
	return indexes
}

func id(steamID int64) string { return strconv.FormatInt(steamID, 10) }
