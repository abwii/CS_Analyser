// Package review helps a team go over its matches: the moments worth a look,
// and the notes left on them.
package review

import (
	"context"
	"net/http"
	"slices"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	KindClutch        = "clutch"
	KindLostAdvantage = "lost_advantage"
	KindUntradedDeath = "untraded_death"
	KindTeamflash     = "teamflash"
)

const (
	minClutchEnemies = 2
	// minAdvantage is the lead in players that should win a round.
	minAdvantage = 2
	// tradeDistance is how close, in game units, a teammate should have been
	// able to answer: about 15 metres.
	tradeDistance = 600
	// minBlindSeconds leaves out the flashes that barely touched a teammate.
	minBlindSeconds = 1.5
)

// Moment is something a team may want to look at again.
type Moment struct {
	Kind    string  `json:"kind"`
	Round   int     `json:"round"`
	Seconds float64 `json:"seconds"`
	Side    string  `json:"side"`
	// PlayerID is who it is about, empty for the whole team.
	PlayerID string `json:"playerId"`
	// OtherID is the teammate who was near an untraded death, or who a flash
	// blinded.
	OtherID string `json:"otherId"`
	// Own and Against count the players alive on each side, for a clutch or a
	// lost advantage.
	Own     int `json:"own"`
	Against int `json:"against"`
	// Won is only of interest for a clutch.
	Won bool `json:"won"`
	// BlindSeconds is how long a teammate was blinded.
	BlindSeconds float64 `json:"blindSeconds"`
}

// DemoReview is what it takes to go over a match.
type DemoReview struct {
	Moments []Moment `json:"moments"`
	// Teams are those of the viewer that can keep notes on the demo.
	Teams []Team `json:"teams"`
	// Books are the strat books of the viewer, those of the teams that played
	// first.
	Books []Book `json:"books"`
}

type Book struct {
	TeamID   string `json:"teamId"`
	TeamName string `json:"teamName"`
	// Opponent tells the book of an opponent from the one of the team.
	Opponent bool `json:"opponent"`
	// CanManage lets the viewer save a strat in it.
	CanManage bool `json:"canManage"`
	// Played tells whether the team is known to have played the demo. TRounds
	// are then its rounds on the T side.
	Played  bool  `json:"played"`
	TRounds []int `json:"tRounds"`
}

type Team struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Players []Player `json:"players"`
}

type Player struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

func NewDemoHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, demoID := r.Context(), pathID(r, "id")
		review := DemoReview{Moments: []Moment{}}
		data, err := matchdata.LoadDemo(ctx, pool, demoID)
		if err == nil {
			for _, round := range data.Rounds {
				review.Moments = append(review.Moments, findMoments(round)...)
			}
			review.Teams, err = loadTeams(ctx, pool, access.FromContext(ctx), demoID)
		}
		if err == nil {
			review.Books, err = loadBooks(ctx, pool, access.FromContext(ctx), demoID)
		}
		if err != nil {
			fail(w, "failed to load the review", err)
			return
		}
		writeJSON(w, http.StatusOK, review)
	}
}

func loadTeams(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, demoID int64) ([]Team, error) {
	teams := []Team{}
	rows, err := pool.Query(
		ctx,
		`SELECT t.id::text, t.name, m.steamid::text, `+nameOf("m.steamid")+`
		FROM demo_access da
		JOIN teams t ON t.id = da.team_id AND t.owner_team_id IS NULL
		JOIN team_members m ON m.team_id = t.id
		WHERE da.demo_id = $1
			AND ($3 OR EXISTS (SELECT 1 FROM team_members v WHERE v.team_id = t.id AND v.steamid = $2 AND v.role IS NOT NULL))
		ORDER BY t.name, t.id, 4`,
		demoID, viewer.SteamID, viewer.Admin,
	)
	if err != nil {
		return nil, err
	}
	var (
		team   Team
		player Player
	)
	_, err = pgx.ForEachRow(rows, []any{&team.ID, &team.Name, &player.ID, &player.Name}, func() error {
		if len(teams) == 0 || teams[len(teams)-1].ID != team.ID {
			teams = append(teams, Team{ID: team.ID, Name: team.Name})
		}
		last := &teams[len(teams)-1]
		last.Players = append(last.Players, player)
		return nil
	})
	return teams, err
}

func loadBooks(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, demoID int64) ([]Book, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT t.id::text, t.name, t.owner_team_id IS NOT NULL, $3 OR m.role IN ('captain', 'coach'), a.team_number IS NOT NULL,
			coalesce((SELECT array_agg(r.round ORDER BY r.round) FROM demo_rounds r WHERE r.demo_id = $1 AND r.t_team_number = a.team_number), '{}')
		FROM teams t
		LEFT JOIN demo_team_affiliations a ON a.demo_id = $1 AND a.team_id = t.id
		LEFT JOIN team_members m ON m.team_id = coalesce(t.owner_team_id, t.id) AND m.steamid = $2
		WHERE $3 OR m.role IS NOT NULL
		ORDER BY a.team_number IS NULL, t.owner_team_id IS NOT NULL, t.name, t.id`,
		demoID, viewer.SteamID, viewer.Admin,
	)
	if err != nil {
		return nil, err
	}
	return pgx.AppendRows([]Book{}, rows, pgx.RowToStructByPos[Book])
}

// findMoments returns the moments of both sides of a round, in order.
func findMoments(round *matchdata.Round) []Moment {
	var moments []Moment
	for _, side := range []string{matchdata.T, matchdata.CT} {
		if last := round.LastAlive(side); last != nil && last.Enemies >= minClutchEnemies {
			moments = append(moments, Moment{
				Kind: KindClutch, Round: round.Number, Seconds: last.Seconds, Side: side,
				PlayerID: id(last.SteamID), Own: 1, Against: last.Enemies, Won: round.WonBy(side),
			})
		}
		if moment, ok := lostAdvantage(round, side); ok {
			moments = append(moments, moment)
		}
	}
	for _, kill := range round.Kills {
		if moment, ok := untradedDeath(round, kill); ok {
			moments = append(moments, moment)
		}
	}
	for _, grenade := range round.Grenades {
		moments = append(moments, teamflashes(round, grenade)...)
	}
	slices.SortStableFunc(moments, func(a, b Moment) int {
		switch {
		case a.Seconds < b.Seconds:
			return -1
		case a.Seconds > b.Seconds:
			return 1
		}
		return 0
	})
	return moments
}

// lostAdvantage finds when a side that lost the round was first well ahead.
func lostAdvantage(round *matchdata.Round, side string) (Moment, bool) {
	if round.WonBy(side) {
		return Moment{}, false
	}
	for _, kill := range round.Kills {
		if kill.Seconds > round.Duration {
			break
		}
		own, against := round.Alive(side, kill.Seconds), round.Alive(matchdata.Opponent(side), kill.Seconds)
		if own-against >= minAdvantage {
			return Moment{
				Kind: KindLostAdvantage, Round: round.Number, Seconds: kill.Seconds, Side: side, Own: own, Against: against,
			}, true
		}
	}
	return Moment{}, false
}

// untradedDeath keeps the deaths that a teammate close by did not answer.
func untradedDeath(round *matchdata.Round, death matchdata.Kill) (Moment, bool) {
	if !death.IsDuel() || death.Seconds > round.Duration {
		return Moment{}, false
	}
	if _, traded := round.Trade(death); traded {
		return Moment{}, false
	}
	teammate, distance, ok := round.ClosestTeammate(death)
	if !ok || distance > tradeDistance {
		return Moment{}, false
	}
	return Moment{
		Kind: KindUntradedDeath, Round: round.Number, Seconds: death.Seconds, Side: death.Victim.Side,
		PlayerID: id(death.Victim.SteamID), OtherID: id(teammate),
	}, true
}

func teamflashes(round *matchdata.Round, grenade matchdata.Grenade) []Moment {
	var moments []Moment
	if grenade.Landed == nil || grenade.Landed.Seconds > round.Duration {
		return nil
	}
	for _, blind := range grenade.Blinds {
		if blind.Enemy || blind.SteamID == grenade.SteamID || blind.Seconds < minBlindSeconds {
			continue
		}
		moments = append(moments, Moment{
			Kind: KindTeamflash, Round: round.Number, Seconds: grenade.Landed.Seconds, Side: grenade.Side,
			PlayerID: id(grenade.SteamID), OtherID: id(blind.SteamID), BlindSeconds: blind.Seconds,
		})
	}
	return moments
}

func id(steamID int64) string {
	return strconv.FormatInt(steamID, 10)
}
