package strats

import (
	"cmp"
	"context"
	"encoding/json"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/signature"
)

const (
	maxGuesses = 3
	// None says that a round is no strat of the book.
	None = "none"
)

// checkpoints are the moments of the round when a guess is made, in seconds.
var checkpoints = []float64{10, 20, 30, signature.MaxSeconds}

// Guess is a strat that looks like a round.
type Guess struct {
	StratID    string  `json:"stratId"`
	Confidence float64 `json:"confidence"`
	// Reasons are what the round has in common with the strat.
	Reasons []signature.Reason `json:"reasons"`
}

// Checkpoint is what can be said after some time in the round.
type Checkpoint struct {
	Seconds float64 `json:"seconds"`
	// StratID is empty when nothing is close enough: the strat is unknown.
	StratID string  `json:"stratId"`
	Guesses []Guess `json:"guesses"`
}

type RecognisedRound struct {
	Round int    `json:"round"`
	Side  string `json:"side"`
	// Confirmed is what someone said it was: a strat, none, or empty.
	Confirmed   string       `json:"confirmed"`
	Checkpoints []Checkpoint `json:"checkpoints"`
}

type Recognition struct {
	// Played is false when the demo is not known to be one of the team.
	Played bool              `json:"played"`
	Rounds []RecognisedRound `json:"rounds"`
}

// Accuracy tells how far to trust the guesses, from the rounds someone checked.
type Accuracy struct {
	// Checked is the number of rounds someone put a name on.
	Checked int `json:"checked"`
	// Named are those the application would put a name on without that help,
	// and Right those where it is the same one.
	Named int `json:"named"`
	Right int `json:"right"`
}

type roundKey struct {
	demoID int64
	round  int
}

// example is a start known to be a strat.
type example struct {
	stratID   string
	mapName   string
	side      string
	signature signature.Signature
	// key is zero for a plan that comes from no round.
	key roundKey
}

// confirmation is what someone said a round was: a strat or none.
type confirmation struct {
	stratID string
	side    string
}

// library is what the strats of a book look like.
type library struct {
	examples  []example
	confirmed map[roundKey]confirmation
	rounds    map[int64][]*matchdata.Round
}

type savedStrat struct {
	id      string
	mapName string
	side    string
	roles   []Role
	demoID  *int64
	round   *int
}

// loadLibrary gathers the examples of a book: the round a strat was written
// from, those someone confirmed, and the plan itself when it has no round.
func loadLibrary(ctx context.Context, pool *pgxpool.Pool, teamID int64, extraDemoID int64) (*library, error) {
	filter := access.FromContext(ctx).DemoFilter()
	lib := &library{confirmed: map[roundKey]confirmation{}, rounds: map[int64][]*matchdata.Round{}}

	rows, err := pool.Query(
		ctx,
		`SELECT id::text, map_name, side, roles, CASE WHEN can_see_demo(source_demo_id, $2) THEN source_demo_id END, source_round
		FROM strats WHERE team_id = $1 ORDER BY id`,
		teamID, filter,
	)
	if err != nil {
		return nil, err
	}
	var saved []savedStrat
	var strat savedStrat
	if _, err := pgx.ForEachRow(rows, []any{&strat.id, &strat.mapName, &strat.side, &strat.roles, &strat.demoID, &strat.round}, func() error {
		saved = append(saved, strat)
		strat.roles = nil
		return nil
	}); err != nil {
		return nil, err
	}

	rows, err = pool.Query(
		ctx,
		`SELECT rs.demo_id, rs.round, coalesce(rs.strat_id::text, $3), CASE WHEN r.t_team_number = a.team_number THEN 't' ELSE 'ct' END
		FROM round_strats rs
		JOIN demo_rounds r ON r.demo_id = rs.demo_id AND r.round = rs.round
		JOIN demo_team_affiliations a ON a.demo_id = rs.demo_id AND a.team_id = rs.team_id
		WHERE rs.team_id = $1 AND can_see_demo(rs.demo_id, $2)`,
		teamID, filter, None,
	)
	if err != nil {
		return nil, err
	}
	var (
		key  roundKey
		said confirmation
	)
	if _, err := pgx.ForEachRow(rows, []any{&key.demoID, &key.round, &said.stratID, &said.side}, func() error {
		lib.confirmed[key] = said
		return nil
	}); err != nil {
		return nil, err
	}

	wanted := map[int64]bool{}
	if extraDemoID != 0 {
		wanted[extraDemoID] = true
	}
	for key := range lib.confirmed {
		wanted[key.demoID] = true
	}
	for _, strat := range saved {
		if strat.demoID != nil {
			wanted[*strat.demoID] = true
		}
	}
	for demoID := range wanted {
		data, err := matchdata.LoadDemo(ctx, pool, demoID)
		if err != nil {
			return nil, err
		}
		lib.rounds[demoID] = data.Rounds
	}

	for _, strat := range saved {
		examples := 0
		add := func(key roundKey) {
			if round := lib.find(key); round != nil && round.MapName == strat.mapName {
				lib.examples = append(lib.examples, example{strat.id, strat.mapName, strat.side, signature.Of(round, strat.side), key})
				examples++
			}
		}
		if strat.demoID != nil && strat.round != nil {
			source := roundKey{*strat.demoID, *strat.round}
			// Someone may have said since that it was another one.
			if said, ok := lib.confirmed[source]; !ok || said.stratID == strat.id {
				add(source)
			}
		}
		for key, said := range lib.confirmed {
			if said.stratID == strat.id && (strat.demoID == nil || strat.round == nil || key != roundKey{*strat.demoID, *strat.round}) {
				add(key)
			}
		}
		if examples == 0 {
			lib.examples = append(lib.examples, example{stratID: strat.id, mapName: strat.mapName, side: strat.side, signature: planSignature(strat.side, strat.roles)})
		}
	}
	return lib, nil
}

func (l *library) find(key roundKey) *matchdata.Round {
	for _, round := range l.rounds[key.demoID] {
		if round.Number == key.round {
			return round
		}
	}
	return nil
}

// planSignature writes down a plan as if it had been played.
func planSignature(side string, roles []Role) signature.Signature {
	spawn := "TSpawn"
	if side == matchdata.CT {
		spawn = "CTSpawn"
	}
	end := 0.0
	for _, role := range roles {
		if len(role.Steps) > 0 {
			end = max(end, role.Steps[len(role.Steps)-1].Seconds+5)
		}
	}
	return signature.OfPlan(spawn, end, func(yield func(signature.Plan) bool) {
		for _, role := range roles {
			plan := signature.Plan{Zone: role.Zone}
			for _, step := range role.Steps {
				event := signature.Event{Kind: step.Kind, Zone: step.Place, Seconds: step.Seconds}
				if step.Kind == Move {
					plan.Moves = append(plan.Moves, event)
				} else {
					plan.Grenades = append(plan.Grenades, event)
				}
			}
			if !yield(plan) {
				return
			}
		}
	})
}

// atlas knows the areas of a map from every round at hand.
func (l *library) atlas(mapName string) signature.Atlas {
	var rounds []*matchdata.Round
	for _, ofDemo := range l.rounds {
		if len(ofDemo) > 0 && ofDemo[0].MapName == mapName {
			rounds = append(rounds, ofDemo...)
		}
	}
	return signature.NewAtlas(rounds)
}

// guess compares a start with the strats of the same map and side. The round
// itself never serves as an example.
func (l *library) guess(atlas signature.Atlas, start signature.Signature, mapName, side string, key roundKey, until float64) Checkpoint {
	type match struct {
		distance float64
		example  example
	}
	closest := map[string]match{}
	for _, candidate := range l.examples {
		if candidate.mapName != mapName || candidate.side != side || candidate.key == key {
			continue
		}
		distance := atlas.Distance(start, candidate.signature, until)
		if best, ok := closest[candidate.stratID]; !ok || distance < best.distance {
			closest[candidate.stratID] = match{distance, candidate}
		}
	}
	matches := make([]match, 0, len(closest))
	for _, found := range closest {
		matches = append(matches, found)
	}
	slices.SortFunc(matches, func(a, b match) int {
		return cmp.Or(cmp.Compare(a.distance, b.distance), cmp.Compare(a.example.stratID, b.example.stratID))
	})

	checkpoint := Checkpoint{Seconds: until, Guesses: []Guess{}}
	for _, found := range matches[:min(len(matches), maxGuesses)] {
		confidence := signature.Confidence(found.distance, until)
		checkpoint.Guesses = append(checkpoint.Guesses, Guess{
			found.example.stratID, math.Round(confidence*100) / 100, signature.Reasons(start, found.example.signature, until),
		})
	}
	if len(checkpoint.Guesses) > 0 && checkpoint.Guesses[0].Confidence >= signature.MinConfidence {
		checkpoint.StratID = checkpoint.Guesses[0].StratID
	}
	return checkpoint
}

// name tells which strat of the book a whole round was: what someone said, or
// else the best guess. It is empty when unknown.
func (l *library) name(atlas signature.Atlas, start signature.Signature, round *matchdata.Round) string {
	key := roundKey{round.DemoID, round.Number}
	if said, ok := l.confirmed[key]; !ok {
		return l.guess(atlas, start, round.MapName, round.Side, key, signature.MaxSeconds).StratID
	} else if said.stratID != None {
		return said.stratID
	}
	return ""
}

// Played names the strats of the book of a team in its rounds, empty for those
// that are unknown.
func Played(ctx context.Context, pool *pgxpool.Pool, teamID int64, rounds []*matchdata.Round) ([]string, error) {
	lib, err := loadLibrary(ctx, pool, teamID, 0)
	if err != nil {
		return nil, err
	}
	byMap := map[string][]*matchdata.Round{}
	for _, round := range rounds {
		byMap[round.MapName] = append(byMap[round.MapName], round)
	}
	atlases := map[string]signature.Atlas{}
	for mapName, ofMap := range byMap {
		atlases[mapName] = signature.NewAtlas(ofMap)
	}
	played := make([]string, len(rounds))
	for i, round := range rounds {
		played[i] = lib.name(atlases[round.MapName], signature.Of(round, round.Side), round)
	}
	return played, nil
}

// NewRecognitionHandler names the strats of a team in a demo. Nothing is
// stored: a change in the book shows at once, on old demos too.
func NewRecognitionHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		demoID, err := strconv.ParseInt(r.URL.Query().Get("demo"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		recognition := Recognition{Rounds: []RecognisedRound{}}
		var teamNumber int
		err = pool.QueryRow(
			ctx, "SELECT team_number FROM demo_team_affiliations WHERE demo_id = $1 AND team_id = $2 AND can_see_demo(demo_id, $3)",
			demoID, pathID(r, "id"), access.FromContext(ctx).DemoFilter(),
		).Scan(&teamNumber)
		if err == pgx.ErrNoRows {
			writeJSON(w, http.StatusOK, recognition)
			return
		}
		var tRounds []int
		if err == nil {
			err = pool.QueryRow(
				ctx, "SELECT coalesce(array_agg(round), '{}') FROM demo_rounds WHERE demo_id = $1 AND t_team_number = $2", demoID, teamNumber,
			).Scan(&tRounds)
		}
		var lib *library
		if err == nil {
			lib, err = loadLibrary(ctx, pool, pathID(r, "id"), demoID)
		}
		if err != nil {
			fail(w, "failed to recognise the strats", err)
			return
		}

		recognition.Played = true
		rounds := lib.rounds[demoID]
		var atlas signature.Atlas
		if len(rounds) > 0 {
			atlas = lib.atlas(rounds[0].MapName)
		}
		for _, round := range rounds {
			side := matchdata.CT
			if slices.Contains(tRounds, round.Number) {
				side = matchdata.T
			}
			key := roundKey{demoID, round.Number}
			recognised := RecognisedRound{Round: round.Number, Side: side, Confirmed: lib.confirmed[key].stratID, Checkpoints: []Checkpoint{}}
			start := signature.Of(round, side)
			for _, until := range checkpoints {
				recognised.Checkpoints = append(recognised.Checkpoints, lib.guess(atlas, start, round.MapName, side, key, until))
			}
			recognition.Rounds = append(recognition.Rounds, recognised)
		}
		writeJSON(w, http.StatusOK, recognition)
	}
}

// NewAccuracyHandler guesses again every round someone checked, without the
// help of that round.
func NewAccuracyHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		lib, err := loadLibrary(r.Context(), pool, pathID(r, "id"), 0)
		if err != nil {
			fail(w, "failed to measure the recognition", err)
			return
		}
		writeJSON(w, http.StatusOK, lib.accuracy())
	}
}

func (l *library) accuracy() Accuracy {
	accuracy := Accuracy{}
	atlases := map[string]signature.Atlas{}
	for key, said := range l.confirmed {
		round := l.find(key)
		if round == nil {
			continue
		}
		atlas, ok := atlases[round.MapName]
		if !ok {
			atlas = l.atlas(round.MapName)
			atlases[round.MapName] = atlas
		}
		accuracy.Checked++
		guessed := l.guess(atlas, signature.Of(round, said.side), round.MapName, said.side, key, signature.MaxSeconds).StratID
		if guessed == "" {
			continue
		}
		accuracy.Named++
		if guessed == said.stratID {
			accuracy.Right++
		}
	}
	return accuracy
}

// NewConfirmHandler keeps what someone says a round was. An empty strat takes
// it back.
func NewConfirmHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			DemoID  string `json:"demoId"`
			Round   int    `json:"round"`
			StratID string `json:"stratId"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		demoID, err := strconv.ParseInt(input.DemoID, 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		ctx, teamID := r.Context(), pathID(r, "id")
		if strings.TrimSpace(input.StratID) == "" {
			if _, err := pool.Exec(ctx, "DELETE FROM round_strats WHERE team_id = $1 AND demo_id = $2 AND round = $3", teamID, demoID, input.Round); err != nil {
				fail(w, "failed to save the strat of the round", err)
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
		var stratID *int64
		if input.StratID != None {
			parsed, err := strconv.ParseInt(input.StratID, 10, 64)
			if err != nil {
				http.Error(w, "invalid strat id", http.StatusBadRequest)
				return
			}
			stratID = &parsed
		}
		saved, err := confirmRound(ctx, pool, teamID, demoID, input.Round, stratID)
		if err != nil {
			fail(w, "failed to save the strat of the round", err)
			return
		}
		if !saved {
			http.Error(w, "the strat must be one of the book, for the map and the side of the round", http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

type execer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// confirmRound says that a round was a strat, or none when it is nil. It saves
// nothing when the team did not play the round or the strat does not fit it.
func confirmRound(ctx context.Context, db execer, teamID, demoID int64, round int, stratID *int64) (saved bool, err error) {
	tag, err := db.Exec(
		ctx,
		`INSERT INTO round_strats (team_id, demo_id, round, strat_id)
		SELECT a.team_id, r.demo_id, r.round, $4::bigint
		FROM demo_team_affiliations a
		JOIN demo_rounds r ON r.demo_id = a.demo_id
		JOIN demos d ON d.id = r.demo_id
		WHERE a.team_id = $1 AND r.demo_id = $2 AND r.round = $3 AND can_see_demo(d.id, $5)
			AND ($4::bigint IS NULL OR EXISTS (
				SELECT 1 FROM strats s WHERE s.id = $4 AND s.team_id = $1 AND s.map_name = d.map_name
					AND (s.side = 't') = (r.t_team_number = a.team_number)
			))
		LIMIT 1
		ON CONFLICT (team_id, demo_id, round) DO UPDATE SET strat_id = excluded.strat_id, created_at = now()`,
		teamID, demoID, round, stratID, access.FromContext(ctx).DemoFilter(),
	)
	return tag.RowsAffected() > 0, err
}
