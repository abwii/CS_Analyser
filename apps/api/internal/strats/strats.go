// Package strats keeps the strat book of a team, and those of its opponents.
package strats

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	maxNameLength = 80
	maxTextLength = 500
	maxZoneLength = 64
	maxRoles      = 5
	maxSteps      = 15
	// maxSeconds is the longest a round can last, plant included.
	maxSeconds  = 160
	maxBodySize = 1 << 16
	// Move is the kind of a step that is not a grenade.
	Move = "move"
)

const (
	TypeDefault = "default"
	TypeExecute = "execute"
	TypeSplit   = "split"
	TypeRush    = "rush"
	TypeFake    = "fake"
	TypeRetake  = "retake"
	TypeAntiEco = "anti_eco"
)

var (
	types     = []string{TypeDefault, TypeExecute, TypeSplit, TypeRush, TypeFake, TypeRetake, TypeAntiEco}
	buys      = []string{"", matchdata.Pistol, matchdata.Eco, matchdata.Force, matchdata.Full}
	stepKinds = []string{Move, "smoke", "flash", "he", "molotov"}

	throwStyles    = []string{matchdata.Stand, matchdata.Run, matchdata.Jump, matchdata.RunJump}
	throwStrengths = []string{"", "full", "medium", "light"}
)

type Strat struct {
	ID      string `json:"id"`
	MapName string `json:"mapName"`
	Side    string `json:"side"`
	Type    string `json:"type"`
	// Buy is empty when the strat goes with any.
	Buy         string `json:"buy"`
	Name        string `json:"name"`
	Description string `json:"description"`
	// Counter is how to beat it, for a strat of an opponent.
	Counter string `json:"counter"`
	Roles   []Role `json:"roles"`
	// Source is the round the strat was written from, if any.
	Source    *Source   `json:"source"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type Source struct {
	DemoID string `json:"demoId"`
	Round  int    `json:"round"`
}

// Role is what one of the five players does.
type Role struct {
	Name string `json:"name"`
	// PlayerID is empty until the role is given to someone.
	PlayerID string `json:"playerId"`
	Zone     string `json:"zone"`
	Task     string `json:"task"`
	Steps    []Step `json:"steps"`
}

// Step is a move to a place, or a grenade that lands there.
type Step struct {
	Seconds float64 `json:"seconds"`
	Kind    string  `json:"kind"`
	Place   string  `json:"place"`
	// From and To are known for a grenade taken from a demo.
	From *Point `json:"from,omitempty"`
	To   *Point `json:"to,omitempty"`
	// Throw goes with From, for a demo or a grenade of the book that tells it.
	Throw *matchdata.Throw `json:"throw,omitempty"`
}

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

type Book struct {
	Strats []Strat `json:"strats"`
	// Places are the names of areas known on each map.
	Places map[string][]string `json:"places"`
}

func (s *Strat) validate() error {
	s.Name, s.Description, s.Counter = strings.TrimSpace(s.Name), strings.TrimSpace(s.Description), strings.TrimSpace(s.Counter)
	switch {
	case s.MapName == "" || len(s.MapName) > maxZoneLength:
		return errors.New("choose a map")
	case s.Side != matchdata.T && s.Side != matchdata.CT:
		return errors.New("side must be t or ct")
	case !slices.Contains(types, s.Type):
		return errors.New("unknown type of strat")
	case !slices.Contains(buys, s.Buy):
		return errors.New("unknown type of buy")
	case s.Name == "" || utf8.RuneCountInString(s.Name) > maxNameLength:
		return errors.New("a name takes 1 to 80 characters")
	case utf8.RuneCountInString(s.Description) > maxTextLength || utf8.RuneCountInString(s.Counter) > maxTextLength:
		return errors.New("a description takes at most 500 characters")
	case len(s.Roles) > maxRoles:
		return errors.New("a strat is played by at most 5 players")
	}
	if s.Roles == nil {
		s.Roles = []Role{}
	}
	players := map[string]bool{}
	for i := range s.Roles {
		role := &s.Roles[i]
		if err := role.validate(); err != nil {
			return err
		}
		if role.PlayerID != "" && players[role.PlayerID] {
			return errors.New("a player can only have one role in a strat")
		}
		players[role.PlayerID] = true
	}
	return nil
}

func (r *Role) validate() error {
	r.Name, r.Zone, r.Task = strings.TrimSpace(r.Name), strings.TrimSpace(r.Zone), strings.TrimSpace(r.Task)
	if utf8.RuneCountInString(r.Name) > maxNameLength || utf8.RuneCountInString(r.Zone) > maxZoneLength ||
		utf8.RuneCountInString(r.Task) > maxTextLength {
		return errors.New("a role is too long")
	}
	if r.PlayerID != "" {
		if _, err := strconv.ParseInt(r.PlayerID, 10, 64); err != nil {
			return errors.New("invalid player id")
		}
	}
	if len(r.Steps) > maxSteps {
		return errors.New("a role takes at most 15 steps")
	}
	if r.Steps == nil {
		r.Steps = []Step{}
	}
	for i := range r.Steps {
		step := &r.Steps[i]
		step.Place = strings.TrimSpace(step.Place)
		if !slices.Contains(stepKinds, step.Kind) || step.Seconds < 0 || step.Seconds > maxSeconds ||
			step.Place == "" || utf8.RuneCountInString(step.Place) > maxZoneLength {
			return errors.New("a step needs a time in the round, a kind and a place")
		}
		if step.Throw != nil && (step.From == nil || !slices.Contains(throwStyles, step.Throw.Style) || !slices.Contains(throwStrengths, step.Throw.Strength)) {
			return errors.New("a throw needs a place to stand, a style and a strength")
		}
	}
	sortSteps(r.Steps)
	return nil
}

func sortSteps(steps []Step) {
	slices.SortStableFunc(steps, func(a, b Step) int {
		switch {
		case a.Seconds < b.Seconds:
			return -1
		case a.Seconds > b.Seconds:
			return 1
		}
		return 0
	})
}

// NewBookHandler lists the strats of a team, by map and side.
func NewBookHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		book := Book{Strats: []Strat{}, Places: map[string][]string{}}
		// The source is only shown to who can still see the demo.
		rows, err := pool.Query(
			r.Context(),
			`SELECT id::text, map_name, side, type, coalesce(buy, ''), name, description, counter, roles, updated_at,
				CASE WHEN can_see_demo(source_demo_id, $2) THEN source_demo_id::text END, source_round
			FROM strats WHERE team_id = $1 ORDER BY map_name, side DESC, type, name, id`,
			pathID(r, "id"), access.FromContext(r.Context()).DemoFilter(),
		)
		if err == nil {
			var (
				strat  Strat
				demoID *string
				round  *int
			)
			_, err = pgx.ForEachRow(rows, []any{
				&strat.ID, &strat.MapName, &strat.Side, &strat.Type, &strat.Buy, &strat.Name, &strat.Description, &strat.Counter, &strat.Roles, &strat.UpdatedAt,
				&demoID, &round,
			}, func() error {
				loaded := strat
				strat.Roles = nil
				if demoID != nil && round != nil {
					loaded.Source = &Source{*demoID, *round}
				}
				book.Strats = append(book.Strats, loaded)
				return nil
			})
		}
		if err == nil {
			err = loadPlaces(r, pool, book.Places)
		}
		if err != nil {
			fail(w, "failed to load the strat book", err)
			return
		}
		writeJSON(w, http.StatusOK, book)
	}
}

// loadPlaces names the areas of the classic plans, and those where someone
// died in a demo the viewer can see.
func loadPlaces(r *http.Request, pool *pgxpool.Pool, places map[string][]string) error {
	add := func(mapName, place string) {
		if mapName != "" && place != "" && !slices.Contains(places[mapName], place) {
			places[mapName] = append(places[mapName], place)
		}
	}
	for _, strat := range classics {
		for _, role := range strat.Roles {
			add(strat.MapName, role.Zone)
			for _, step := range role.Steps {
				add(strat.MapName, step.Place)
			}
		}
	}
	rows, err := pool.Query(
		r.Context(),
		`SELECT DISTINCT d.map_name, k.victim_callout FROM demo_kills k JOIN demos d ON d.id = k.demo_id
		WHERE d.map_name IS NOT NULL AND k.victim_callout IS NOT NULL AND can_see_demo(d.id, $1)`,
		access.FromContext(r.Context()).DemoFilter(),
	)
	if err != nil {
		return err
	}
	var mapName, place string
	if _, err := pgx.ForEachRow(rows, []any{&mapName, &place}, func() error {
		add(mapName, place)
		return nil
	}); err != nil {
		return err
	}
	for _, names := range places {
		slices.Sort(names)
	}
	return nil
}

func readStrat(w http.ResponseWriter, r *http.Request) (strat Strat, ok bool) {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&strat); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return strat, false
	}
	if err := strat.validate(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return strat, false
	}
	return strat, true
}

const insertStrat = `INSERT INTO strats (team_id, map_name, side, type, buy, name, description, roles, source_demo_id, source_round, counter)
	SELECT $1::bigint, $2::text, $3::text, $4::text, nullif($5::text, ''), $6::text, $7::text, $8::jsonb, source.demo_id, source.round, $12::text
	FROM (SELECT 1) AS one
	LEFT JOIN demo_rounds source ON source.demo_id = $9 AND source.round = $10 AND can_see_demo(source.demo_id, $11)
	RETURNING id::text`

func NewCreateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		strat, ok := readStrat(w, r)
		if !ok {
			return
		}
		var (
			demoID *int64
			round  *int
		)
		if strat.Source != nil {
			parsed, err := strconv.ParseInt(strat.Source.DemoID, 10, 64)
			if err != nil {
				http.Error(w, "invalid demo id", http.StatusBadRequest)
				return
			}
			demoID, round = &parsed, &strat.Source.Round
		}
		var stratID string
		if err := pool.QueryRow(
			r.Context(), insertStrat,
			pathID(r, "id"), strat.MapName, strat.Side, strat.Type, strat.Buy, strat.Name, strat.Description, strat.Roles,
			demoID, round, access.FromContext(r.Context()).DemoFilter(), strat.Counter,
		).Scan(&stratID); err != nil {
			fail(w, "failed to save the strat", err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": stratID})
	}
}

// NewUpdateHandler replaces a strat. Its source does not change.
func NewUpdateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		strat, ok := readStrat(w, r)
		if !ok {
			return
		}
		tag, err := pool.Exec(
			r.Context(),
			`UPDATE strats SET map_name = $3, side = $4, type = $5, buy = nullif($6::text, ''), name = $7, description = $8, roles = $9, counter = $10, updated_at = now()
			WHERE id = $1 AND team_id = $2`,
			pathID(r, "stratId"), pathID(r, "id"), strat.MapName, strat.Side, strat.Type, strat.Buy, strat.Name, strat.Description, strat.Roles,
			strat.Counter,
		)
		finish(w, tag.RowsAffected(), err)
	}
}

func NewDeleteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tag, err := pool.Exec(r.Context(), "DELETE FROM strats WHERE id = $1 AND team_id = $2", pathID(r, "stratId"), pathID(r, "id"))
		finish(w, tag.RowsAffected(), err)
	}
}

func finish(w http.ResponseWriter, changed int64, err error) {
	switch {
	case err != nil:
		fail(w, "failed to change the strat", err)
	case changed == 0:
		http.Error(w, "strat not found", http.StatusNotFound)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// pathID reads an id of the path. An invalid one is 0, which matches nothing.
func pathID(r *http.Request, name string) int64 {
	value, _ := strconv.ParseInt(r.PathValue(name), 10, 64)
	return value
}

func fail(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		log.Printf("failed to write strat response: %v", err)
	}
}
