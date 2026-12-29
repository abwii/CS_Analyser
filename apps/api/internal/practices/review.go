package practices

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/strats"
	"github.com/wbach/cs-analyser/apps/api/internal/teamwork"
)

// A scrim dated this close to a practice is its demo: both dates are typed by
// hand. With two practices in a row, it goes to the closest one.
const (
	playedFrom  = 12 * time.Hour
	playedUntil = 24 * time.Hour
	// earlierMatches is what the measure of the goal is compared with.
	earlierMatches = 10
)

// Details are a practice, its program, who comes and what came out of it.
type Details struct {
	Practice
	Program []Part   `json:"program"`
	Players []Player `json:"players"`
	Review  Review   `json:"review"`
}

type Player struct {
	PlayerID string `json:"playerId"`
	Name     string `json:"name"`
	// Answer is empty until the player gave it.
	Answer string `json:"answer"`
}

// Review is empty until a demo of the practice is in.
type Review struct {
	Demos []Demo `json:"demos"`
	// Rounds are those of the demos. The figures refer to them by position.
	Rounds []dossier.Round `json:"rounds"`
	Strats []Strat         `json:"strats"`
	// Goal is null without a measure, or when it never came up.
	Goal *Goal `json:"goal"`
}

type Demo struct {
	ID            string    `json:"id"`
	MapName       string    `json:"mapName"`
	PlayedAt      time.Time `json:"playedAt"`
	OwnScore      int       `json:"ownScore"`
	OpponentScore int       `json:"opponentScore"`
}

// Strat is one that was planned or played.
type Strat struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Side    string `json:"side"`
	Planned bool   `json:"planned"`
	// Rounds are those where it was played, Won the ones won among them.
	Rounds []int         `json:"rounds"`
	Won    dossier.Share `json:"won"`
}

// Goal compares a measure with what it was over the matches before.
type Goal struct {
	Now teamwork.Measure `json:"now"`
	// Before holds no round: they are not in the list.
	Before  teamwork.Measure `json:"before"`
	Matches int              `json:"matches"`
}

func NewHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		details, err := load(r.Context(), pool, pathID(r, "id"), pathID(r, "practiceId"))
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "practice not found", http.StatusNotFound)
			return
		}
		if err != nil {
			fail(w, "failed to load the practice", err)
			return
		}
		writeJSON(w, http.StatusOK, details)
	}
}

func load(ctx context.Context, pool *pgxpool.Pool, teamID, practiceID int64) (Details, error) {
	viewer := access.FromContext(ctx)
	var details Details
	rows, err := pool.Query(ctx, selectPractice+" AND p.id = $3 AND p.team_id = $4", viewer.SteamID, viewer.Admin, practiceID, teamID)
	if err != nil {
		return details, err
	}
	if details.Practice, err = pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Practice]); err != nil {
		return details, err
	}
	if err := pool.QueryRow(ctx, "SELECT program FROM practices WHERE id = $1", practiceID).Scan(&details.Program); err != nil {
		return details, err
	}
	rows, err = pool.Query(
		ctx,
		`SELECT tm.steamid::text, coalesce((
				SELECT p.value ->> 'name'
				FROM demos d CROSS JOIN LATERAL jsonb_array_elements(d.players) AS p (value)
				WHERE d.players @> jsonb_build_array(jsonb_build_object('steamid', tm.steamid)) AND (p.value ->> 'steamid')::bigint = tm.steamid
				ORDER BY d.played_at DESC LIMIT 1
			), ''),
			coalesce(pp.answer, '')
		FROM team_members tm
		LEFT JOIN practice_presence pp ON pp.steamid = tm.steamid AND pp.practice_id = $2
		WHERE tm.team_id = $1 ORDER BY tm.role IS NULL, tm.id`,
		teamID, practiceID,
	)
	if err != nil {
		return details, err
	}
	if details.Players, err = pgx.AppendRows([]Player{}, rows, pgx.RowToStructByPos[Player]); err != nil {
		return details, err
	}
	details.Review, err = review(ctx, pool, viewer, teamID, practiceID, details)
	return details, err
}

func review(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, teamID, practiceID int64, details Details) (Review, error) {
	result := Review{Rounds: []dossier.Round{}, Strats: []Strat{}}
	rows, err := pool.Query(
		ctx,
		`SELECT d.id::text, coalesce(d.map_name, ''), d.played_at,
			CASE own.team_number WHEN 2 THEN d.team_t_score ELSE d.team_ct_score END,
			CASE own.team_number WHEN 2 THEN d.team_ct_score ELSE d.team_t_score END
		FROM practices p
		JOIN demos d ON d.played_at BETWEEN p.scheduled_at - $3::interval AND p.scheduled_at + $4::interval
			AND (p.map_name = '' OR p.map_name = d.map_name) AND d.match_type = 'scrim'
		JOIN demo_team_affiliations own ON own.demo_id = d.id AND own.team_id = p.team_id
		WHERE p.id = $1 AND can_see_demo(d.id, $2) AND NOT EXISTS (
			SELECT 1 FROM practices o
			WHERE o.team_id = p.team_id AND o.id <> p.id AND (o.map_name = '' OR o.map_name = d.map_name)
				AND abs(extract(epoch FROM d.played_at - o.scheduled_at)) < abs(extract(epoch FROM d.played_at - p.scheduled_at))
		)
		ORDER BY d.played_at, d.id`,
		practiceID, viewer.DemoFilter(), playedFrom, playedUntil,
	)
	if err != nil {
		return result, err
	}
	if result.Demos, err = pgx.AppendRows([]Demo{}, rows, pgx.RowToStructByPos[Demo]); err != nil || len(result.Demos) == 0 {
		return result, err
	}

	filter := matchdata.Filter{TeamID: teamID, Filter: demofilter.All(), Viewer: viewer.DemoFilter()}
	var played matchdata.Dataset
	for _, demo := range result.Demos {
		one := filter
		if one.DemoID, err = strconv.ParseInt(demo.ID, 10, 64); err != nil {
			return result, err
		}
		data, err := matchdata.Load(ctx, pool, one)
		if err != nil {
			return result, err
		}
		played.Rounds = append(played.Rounds, data.Rounds...)
	}
	result.Rounds = dossier.References(played)

	names, err := strats.Played(ctx, pool, teamID, played.Rounds)
	if err != nil {
		return result, err
	}
	if result.Strats, err = reviewStrats(ctx, pool, teamID, details.Program, played.Rounds, names); err != nil {
		return result, err
	}

	if details.Measure != "" {
		if now, ok := teamwork.Measures(played.Rounds)[details.Measure]; ok {
			filter.Before, filter.Latest = result.Demos[0].PlayedAt, earlierMatches
			earlier, err := matchdata.Load(ctx, pool, filter)
			if err != nil {
				return result, err
			}
			before, ok := teamwork.Measures(earlier.Rounds)[details.Measure]
			if !ok {
				before.ID = details.Measure
			}
			before.Good, before.Bad = []int{}, []int{}
			result.Goal = &Goal{Now: now, Before: before, Matches: earlier.Demos()}
		}
	}
	return result, nil
}

// reviewStrats lists the strats planned, played or not, then the others that
// were played. A strat taken out of the book since is left out.
func reviewStrats(ctx context.Context, pool *pgxpool.Pool, teamID int64, program []Part, rounds []*matchdata.Round, names []string) ([]Strat, error) {
	rows, err := pool.Query(ctx, "SELECT id::text, name, side FROM strats WHERE team_id = $1 ORDER BY name, id", teamID)
	if err != nil {
		return nil, err
	}
	book, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Strat, error) {
		strat := Strat{Rounds: []int{}}
		err := row.Scan(&strat.ID, &strat.Name, &strat.Side)
		return strat, err
	})
	if err != nil {
		return nil, err
	}
	planned, others := []Strat{}, []Strat{}
	for _, strat := range book {
		won := []int{}
		for i, name := range names {
			if name == strat.ID {
				strat.Rounds = append(strat.Rounds, i)
				if rounds[i].Won {
					won = append(won, i)
				}
			}
		}
		strat.Won = dossier.NewShare(won, len(strat.Rounds))
		strat.Planned = slices.ContainsFunc(program, func(part Part) bool { return part.StratID == strat.ID })
		if strat.Planned {
			planned = append(planned, strat)
		} else if len(strat.Rounds) > 0 {
			others = append(others, strat)
		}
	}
	return append(planned, others...), nil
}
