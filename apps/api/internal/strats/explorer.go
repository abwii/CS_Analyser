package strats

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
	"github.com/wbach/cs-analyser/apps/api/internal/opening"
	"github.com/wbach/cs-analyser/apps/api/internal/signature"
)

// maxCompared is how many rounds of a side and a buy are compared with each
// other, the latest ones.
const maxCompared = 150

// ExploredRound is a round with its opening.
type ExploredRound struct {
	dossier.Round
	opening.Opening
	// Opponent is empty when it is not a team the viewer follows.
	Opponent string `json:"opponent"`
	// OwnScore and EnemyScore are those before the round.
	OwnScore   int `json:"ownScore"`
	EnemyScore int `json:"enemyScore"`
	// After is won or lost, for the round before on the same side.
	After string `json:"after"`
	// StratID is the strat of the book it was, empty when unknown.
	StratID string `json:"stratId"`
}

// RoundGroup is a set of rounds that look alike.
type RoundGroup struct {
	Side string `json:"side"`
	Buy  string `json:"buy"`
	// Rounds are positions in the list of the explorer.
	Rounds []int `json:"rounds"`
	// Typical is the round to watch.
	Typical int `json:"typical"`
	// Name is what the typical round looks like.
	Name string `json:"name"`
	// StratID is the strat of the book most of these rounds are.
	StratID string `json:"stratId"`
}

type Explorer struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	MapName   string          `json:"mapName"`
	Matches   int             `json:"matches"`
	MinSample int             `json:"minSample"`
	Rounds    []ExploredRound `json:"rounds"`
	Groups    []RoundGroup    `json:"groups"`
}

// NewExplorerHandler lists the openings of a team on a map, and those it plays
// again and again.
func NewExplorerHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, teamID, mapName := r.Context(), pathID(r, "id"), r.URL.Query().Get("map")
		if mapName == "" {
			http.Error(w, "map is required", http.StatusBadRequest)
			return
		}
		matchTypes, err := matchtype.ParseFilter(r.URL.Query().Get("types"))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		explorer := Explorer{ID: strconv.FormatInt(teamID, 10), MapName: mapName, MinSample: dossier.MinSample}
		err = pool.QueryRow(ctx, "SELECT name FROM teams WHERE id = $1", teamID).Scan(&explorer.Name)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}
		var (
			data      matchdata.Dataset
			lib       *library
			opponents map[string]string
		)
		if err == nil {
			data, err = matchdata.Load(ctx, pool, matchdata.Filter{
				TeamID: teamID, MapName: mapName, Types: matchTypes, Viewer: access.FromContext(ctx).DemoFilter(),
			})
		}
		if err == nil {
			lib, err = loadLibrary(ctx, pool, teamID, 0)
		}
		if err == nil {
			opponents, err = loadOpponents(ctx, pool, teamID)
		}
		if err != nil {
			fail(w, "failed to load the openings", err)
			return
		}
		explorer.explore(data, lib, opponents)
		writeJSON(w, http.StatusOK, explorer)
	}
}

// loadOpponents names the other team of each demo, when it belongs to the
// people who follow this one.
func loadOpponents(ctx context.Context, pool *pgxpool.Pool, teamID int64) (map[string]string, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT a.demo_id::text, min(other.name)
		FROM teams own
		JOIN demo_team_affiliations a ON a.team_id = own.id
		JOIN demo_team_affiliations b ON b.demo_id = a.demo_id AND b.team_number <> a.team_number
		JOIN teams other ON other.id = b.team_id
		WHERE own.id = $1 AND coalesce(own.owner_team_id, own.id) IN (other.id, other.owner_team_id)
		GROUP BY a.demo_id`,
		teamID,
	)
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	var demoID, name string
	_, err = pgx.ForEachRow(rows, []any{&demoID, &name}, func() error {
		names[demoID] = name
		return nil
	})
	return names, err
}

func (e *Explorer) explore(data matchdata.Dataset, lib *library, opponents map[string]string) {
	atlas := signature.NewAtlas(data.Rounds)
	starts := make([]signature.Signature, len(data.Rounds))
	e.Matches, e.Rounds, e.Groups = data.Demos(), make([]ExploredRound, len(data.Rounds)), []RoundGroup{}
	for i, reference := range dossier.References(data) {
		round := data.Rounds[i]
		starts[i] = signature.Of(round, round.Side)
		e.Rounds[i] = ExploredRound{Round: reference, Opening: opening.Of(round, atlas), Opponent: opponents[reference.DemoID]}

		key := roundKey{round.DemoID, round.Number}
		if said, ok := lib.confirmed[key]; !ok {
			e.Rounds[i].StratID = lib.guess(atlas, starts[i], round.MapName, round.Side, key, signature.MaxSeconds).StratID
		} else if said.stratID != None {
			e.Rounds[i].StratID = said.stratID
		}
	}
	e.keepScore()
	e.findGroups(data, atlas, starts)
}

// keepScore replays the score of each match.
func (e *Explorer) keepScore() {
	order := make([]int, len(e.Rounds))
	for i := range order {
		order[i] = i
	}
	slices.SortFunc(order, func(a, b int) int {
		return cmp.Or(cmp.Compare(e.Rounds[a].DemoID, e.Rounds[b].DemoID), cmp.Compare(e.Rounds[a].Round.Round, e.Rounds[b].Round.Round))
	})
	for at := 1; at < len(order); at++ {
		before, round := &e.Rounds[order[at-1]], &e.Rounds[order[at]]
		if before.DemoID != round.DemoID {
			continue
		}
		round.OwnScore, round.EnemyScore = before.OwnScore, before.EnemyScore
		after := "lost"
		if before.Won {
			after = "won"
			round.OwnScore++
		} else {
			round.EnemyScore++
		}
		// Money starts again at the half.
		if before.Side == round.Side {
			round.After = after
		}
	}
}

func (e *Explorer) findGroups(data matchdata.Dataset, atlas signature.Atlas, starts []signature.Signature) {
	type plan struct{ side, buy string }
	byPlan := map[plan][]int{}
	for i, round := range e.Rounds {
		byPlan[plan{round.Side, round.Buy}] = append(byPlan[plan{round.Side, round.Buy}], i)
	}
	for _, side := range []string{matchdata.T, matchdata.CT} {
		for _, buy := range []string{matchdata.Full, matchdata.Force, matchdata.Eco, matchdata.Pistol} {
			played := byPlan[plan{side, buy}]
			slices.SortStableFunc(played, func(a, b int) int { return e.Rounds[b].PlayedAt.Compare(e.Rounds[a].PlayedAt) })
			played = played[:min(len(played), maxCompared)]
			compared := make([]signature.Signature, len(played))
			for i, position := range played {
				compared[i] = starts[position]
			}
			for _, found := range atlas.Groups(compared) {
				group := RoundGroup{Side: side, Buy: buy, Typical: played[found.Typical]}
				strats := map[string]int{}
				for _, i := range found.Members {
					group.Rounds = append(group.Rounds, played[i])
					strats[e.Rounds[played[i]].StratID]++
				}
				for stratID, rounds := range strats {
					if stratID != "" && 2*rounds > len(group.Rounds) {
						group.StratID = stratID
					}
				}
				group.Name = draft(data.Rounds[group.Typical], side, nil).Name
				e.Groups = append(e.Groups, group)
			}
		}
	}
}

// NewGroupHandler keeps rounds that look alike as a strat: a new one, written
// from the first round, or one of the book.
func NewGroupHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Name    string   `json:"name"`
			StratID string   `json:"stratId"`
			Side    string   `json:"side"`
			Rounds  []Source `json:"rounds"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if len(input.Rounds) == 0 || len(input.Rounds) > maxCompared || (input.Side != matchdata.T && input.Side != matchdata.CT) {
			http.Error(w, "a side and 1 to 150 rounds are required", http.StatusBadRequest)
			return
		}
		demoIDs := make([]int64, len(input.Rounds))
		for i, round := range input.Rounds {
			demoID, err := strconv.ParseInt(round.DemoID, 10, 64)
			if err != nil {
				http.Error(w, "invalid demo id", http.StatusBadRequest)
				return
			}
			demoIDs[i] = demoID
		}

		ctx, teamID := r.Context(), pathID(r, "id")
		var strat Strat
		if input.StratID == "" {
			var err error
			strat, err = draftRound(ctx, pool, teamID, demoIDs[0], input.Rounds[0].Round, input.Side)
			if errors.Is(err, errRoundNotFound) {
				http.Error(w, "round not found", http.StatusNotFound)
				return
			}
			if err != nil {
				fail(w, "failed to load the round", err)
				return
			}
			if strings.TrimSpace(input.Name) != "" {
				strat.Name = input.Name
			}
			if err := strat.validate(); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
		} else if _, err := strconv.ParseInt(input.StratID, 10, 64); err != nil {
			http.Error(w, "invalid strat id", http.StatusBadRequest)
			return
		}

		errMisfit := errors.New("the rounds must be of the team, for the map and the side of the strat")
		stratID := input.StratID
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			if stratID == "" {
				if err := tx.QueryRow(
					ctx, insertStrat,
					teamID, strat.MapName, strat.Side, strat.Type, strat.Buy, strat.Name, strat.Description, strat.Roles,
					demoIDs[0], input.Rounds[0].Round, access.FromContext(ctx).DemoFilter(), strat.Counter,
				).Scan(&stratID); err != nil {
					return err
				}
			}
			id, err := strconv.ParseInt(stratID, 10, 64)
			if err != nil {
				return err
			}
			for i, round := range input.Rounds {
				saved, err := confirmRound(ctx, tx, teamID, demoIDs[i], round.Round, &id)
				if err != nil {
					return err
				}
				if !saved {
					return errMisfit
				}
			}
			return nil
		})
		if errors.Is(err, errMisfit) {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if err != nil {
			fail(w, "failed to save the strat", err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": stratID})
	}
}
