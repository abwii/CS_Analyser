// Package duels shows where the players of a team kill and die on a map.
package duels

import (
	"cmp"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	awp = "AWP"
	// holdSeconds is how long a player has to stay for it to be a post.
	holdSeconds = 4
	// holdReach is how far, in game units, a player can move and still hold
	// the same place.
	holdReach = 150
)

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

// Duel is a kill between the two teams, seen from the team.
type Duel struct {
	// Round is a position in the list of rounds.
	Round   int     `json:"round"`
	Seconds float64 `json:"seconds"`
	Won     bool    `json:"won"`
	// First is set on the duel that opens the round.
	First bool `json:"first"`
	// Player is the one of the team.
	Player string `json:"player"`
	Enemy  string `json:"enemy"`
	// Weapon is the one of the killer.
	Weapon   string `json:"weapon"`
	Headshot bool   `json:"headshot"`
	At       Point  `json:"at"`
	Callout  string `json:"callout"`
	EnemyAt  Point  `json:"enemyAt"`
}

// Post is a place a player holds with the AWP.
type Post struct {
	Player  string `json:"player"`
	Side    string `json:"side"`
	Callout string `json:"callout"`
	// Held counts the rounds, among those where the player had the AWP.
	Held dossier.Share `json:"held"`
	// Seconds is when the player usually gets there.
	Seconds float64 `json:"seconds"`
	At      Point   `json:"at"`
}

// List returns the duels of the team. Those after the end of a round and those
// without positions are left out.
func List(data matchdata.Dataset) []Duel {
	duels := []Duel{}
	for i, round := range data.Rounds {
		first := true
		for _, kill := range round.Kills {
			if !kill.IsDuel() || kill.Seconds > round.Duration {
				continue
			}
			opening := first
			first = false
			if kill.Attacker.At == nil || kill.Victim.At == nil {
				continue
			}
			own, enemy := *kill.Attacker, kill.Victim
			won := own.Side == round.Side
			if !won {
				own, enemy = enemy, own
			}
			duels = append(duels, Duel{
				Round: i, Seconds: kill.Seconds, Won: won, First: opening,
				Player: strconv.FormatInt(own.SteamID, 10), Enemy: strconv.FormatInt(enemy.SteamID, 10),
				Weapon: kill.Weapon, Headshot: kill.Headshot,
				At: Point(*own.At), Callout: own.Callout, EnemyAt: Point(*enemy.At),
			})
		}
	}
	return duels
}

type hold struct {
	round int
	matchdata.Sample
}

type postKey struct {
	player        int64
	side, callout string
}

// Posts returns where the players of the team hold with the AWP, the most
// usual places first.
func Posts(data matchdata.Dataset) []Post {
	armed := map[postKey]int{}
	holds := map[postKey][]hold{}
	for i, round := range data.Rounds {
		for _, player := range round.Players {
			if player.Side != round.Side || player.PrimaryWeapon != awp {
				continue
			}
			armed[postKey{player.SteamID, round.Side, ""}]++
			seen := map[string]bool{}
			for _, spot := range held(round.Tracks[player.SteamID]) {
				if !seen[spot.Callout] {
					seen[spot.Callout] = true
					key := postKey{player.SteamID, round.Side, spot.Callout}
					holds[key] = append(holds[key], hold{i, spot})
				}
			}
		}
	}

	posts := []Post{}
	for key, spots := range holds {
		rounds, seconds := make([]int, len(spots)), make([]float64, len(spots))
		for i, spot := range spots {
			rounds[i], seconds[i] = spot.round, spot.Seconds
		}
		slices.Sort(seconds)
		posts = append(posts, Post{
			Player: strconv.FormatInt(key.player, 10), Side: key.side, Callout: key.callout,
			Held:    dossier.NewShare(rounds, armed[postKey{key.player, key.side, ""}]),
			Seconds: seconds[len(seconds)/2], At: Point(central(spots)),
		})
	}
	slices.SortFunc(posts, func(a, b Post) int {
		return cmp.Or(
			cmp.Compare(len(b.Held.Rounds), len(a.Held.Rounds)),
			cmp.Compare(a.Player, b.Player), cmp.Compare(a.Side, b.Side), cmp.Compare(a.Callout, b.Callout),
		)
	})
	return posts
}

// held returns the places where a player stayed, with when they got there.
// Waiting in a spawn is not holding.
func held(track []matchdata.Sample) []matchdata.Sample {
	places := []matchdata.Sample{}
	for start := 0; start < len(track); {
		end := start
		for end+1 < len(track) && matchdata.Distance(track[start].Point, track[end+1].Point) <= holdReach {
			end++
		}
		if track[end].Seconds-track[start].Seconds >= holdSeconds && track[start].Callout != "" && !strings.Contains(track[start].Callout, "Spawn") {
			places = append(places, track[start])
		}
		start = end + 1
	}
	return places
}

// central returns the spot closest to all the others: unlike their average, it
// is somewhere a player can stand.
func central(spots []hold) matchdata.Point {
	best, least := spots[0].Point, math.Inf(1)
	for _, spot := range spots {
		total := 0.0
		for _, other := range spots {
			total += matchdata.Distance(spot.Point, other.Point)
		}
		if total < least {
			best, least = spot.Point, total
		}
	}
	return best
}
