package preparation

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
	"github.com/wbach/cs-analyser/apps/api/internal/teams"
	"github.com/wbach/cs-analyser/apps/api/internal/veto"
)

// wantedMatches is the number of opponent matches that makes its tendencies
// worth something, the same as on the scouting page.
const wantedMatches = 5

// A demo of the two teams dated this close to the match is the match itself:
// the date is typed by hand and sometimes only gives the day.
const (
	playedFrom  = 24 * time.Hour
	playedUntil = 36 * time.Hour
)

// Preparation is everything needed to follow the steps of a match.
type Preparation struct {
	Match
	// OpponentRoster is the number of players known in the opponent's roster.
	OpponentRoster int `json:"opponentRoster"`
	// OpponentMatches counts the opponent's demos, OwnMatches the team's.
	OpponentMatches int `json:"opponentMatches"`
	OwnMatches      int `json:"ownMatches"`
	WantedMatches   int `json:"wantedMatches"`
	// MapPlans rates the maps of the active pool, best for the team first.
	MapPlans []MapPlan `json:"mapPlans"`
	// Veto is null when the order of bans does not fit the pool.
	Veto         *VetoPlan     `json:"veto"`
	Instructions []Instruction `json:"instructions"`
	Played       []PlayedMap   `json:"played"`
}

// PlayedMap is a map of the match, once its demo is in.
type PlayedMap struct {
	DemoID        string    `json:"demoId"`
	MapName       string    `json:"mapName"`
	PlayedAt      time.Time `json:"playedAt"`
	OwnScore      int       `json:"ownScore"`
	OpponentScore int       `json:"opponentScore"`
	// Report sets what the opponent did against what its earlier matches
	// announced.
	Report dossier.Report `json:"report"`
}

func NewHandler(pool *pgxpool.Pool, activeMaps teams.ActiveMapsFunc) http.HandlerFunc {
	return withMatch(func(w http.ResponseWriter, r *http.Request, matchID int64) {
		preparation, err := load(r.Context(), pool, activeMaps, teamID(r), matchID)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "match not found", http.StatusNotFound)
			return
		}
		if err != nil {
			fail(w, "failed to load the match", err)
			return
		}
		writeJSON(w, http.StatusOK, preparation)
	})
}

func load(ctx context.Context, pool *pgxpool.Pool, activeMaps teams.ActiveMapsFunc, teamID, matchID int64) (Preparation, error) {
	viewer := access.FromContext(ctx)
	result := Preparation{WantedMatches: wantedMatches}
	rows, err := pool.Query(ctx, selectMatch+" AND m.team_id = $3 AND m.id = $4", viewer.SteamID, viewer.Admin, teamID, matchID)
	if err != nil {
		return result, err
	}
	if result.Match, err = pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Match]); err != nil {
		return result, err
	}
	opponentID, err := strconv.ParseInt(result.OpponentID, 10, 64)
	if err != nil {
		return result, err
	}
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM team_members WHERE team_id = $1", opponentID).Scan(&result.OpponentRoster); err != nil {
		return result, err
	}

	own, err := teams.MapRecords(ctx, pool, teamID, viewer)
	if err != nil {
		return result, err
	}
	opponent, err := teams.MapRecords(ctx, pool, opponentID, viewer)
	if err != nil {
		return result, err
	}
	for _, record := range own {
		result.OwnMatches += record.Matches
	}
	for _, record := range opponent {
		result.OpponentMatches += record.Matches
	}

	mapPool, err := activeMaps(ctx)
	if err != nil {
		return result, err
	}
	result.MapPlans = compareMaps(mapPool, own, opponent)
	if steps, err := veto.Steps(result.Format, result.VetoOrder, len(mapPool)); err == nil {
		plan := planVeto(steps, result.StartsVeto, result.MapPlans)
		result.Veto = &plan
	}

	if result.Instructions, err = loadInstructions(ctx, pool, matchID); err != nil {
		return result, err
	}
	result.Played, err = loadPlayed(ctx, pool, viewer, teamID, opponentID, result.ScheduledAt)
	return result, err
}

func loadPlayed(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, teamID, opponentID int64, at time.Time) ([]PlayedMap, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT d.id::text, coalesce(d.map_name, ''), d.played_at,
			CASE own.team_number WHEN 2 THEN d.team_t_score ELSE d.team_ct_score END,
			CASE own.team_number WHEN 2 THEN d.team_ct_score ELSE d.team_t_score END
		FROM demos d
		JOIN demo_team_affiliations own ON own.demo_id = d.id AND own.team_id = $1
		JOIN demo_team_affiliations other ON other.demo_id = d.id AND other.team_id = $2 AND other.team_number <> own.team_number
		WHERE d.played_at BETWEEN $3 AND $4 AND can_see_demo(d.id, $5)
		ORDER BY d.played_at, d.id`,
		teamID, opponentID, at.Add(-playedFrom), at.Add(playedUntil), viewer.DemoFilter(),
	)
	if err != nil {
		return nil, err
	}
	played, err := pgx.AppendRows([]PlayedMap{}, rows, func(row pgx.CollectableRow) (PlayedMap, error) {
		var m PlayedMap
		err := row.Scan(&m.DemoID, &m.MapName, &m.PlayedAt, &m.OwnScore, &m.OpponentScore)
		return m, err
	})
	if err != nil {
		return nil, err
	}
	types, err := matchtype.ParseFilter("")
	if err != nil {
		return nil, err
	}
	for i := range played {
		demoID, err := strconv.ParseInt(played[i].DemoID, 10, 64)
		if err != nil {
			return nil, err
		}
		filter := matchdata.Filter{TeamID: opponentID, MapName: played[i].MapName, Types: types, Viewer: viewer.DemoFilter()}
		inMatch, before := filter, filter
		inMatch.DemoID, before.Before = demoID, played[i].PlayedAt
		match, err := matchdata.Load(ctx, pool, inMatch)
		if err != nil {
			return nil, err
		}
		earlier, err := matchdata.Load(ctx, pool, before)
		if err != nil {
			return nil, err
		}
		played[i].Report = dossier.Compare(earlier, match)
	}
	return played, nil
}
