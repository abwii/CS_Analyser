package grenades

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/radar"
)

const (
	// latestDemos is how many demos of a map are read when nobody says.
	latestDemos   = 100
	maxNameLength = 80
	maxNoteLength = 300
	maxSaved      = 500
	maxBodySize   = 1 << 13
)

// Library is what GET /teams/{id}/grenades answers.
type Library struct {
	Map radar.Map `json:"map"`
	// Matches were read. Outdated ones were processed before throws were
	// recorded, and give nothing.
	Matches  int               `json:"matches"`
	Outdated int               `json:"outdated"`
	Names    map[string]string `json:"names"`
	Targets  []Target          `json:"targets"`
}

// Saved is a grenade of the book of a team.
type Saved struct {
	ID      string `json:"id"`
	MapName string `json:"mapName"`
	Side    string `json:"side"`
	Name    string `json:"name"`
	Note    string `json:"note"`
	Lineup
}

// NewLibraryHandler lists the grenades thrown on a map: those of the team, or
// with "by=all" those of every demo the viewer can see.
func NewLibraryHandler(pool *pgxpool.Pool, publicBaseURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		mapName, by := r.URL.Query().Get("map"), r.URL.Query().Get("by")
		if mapName == "" || (by != "" && by != "team" && by != "all") {
			http.Error(w, "a map is required, and by must be team or all", http.StatusBadRequest)
			return
		}
		filter, err := demofilter.Parse(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if filter.Latest == 0 {
			filter.Latest = latestDemos
		}
		library, err := load(r.Context(), pool, pathID(r, "id"), mapName, by == "all", filter)
		if err == nil {
			library.Map, err = radar.Load(r.Context(), pool, mapName, publicBaseURL)
		}
		if err != nil {
			fail(w, "failed to load the grenades", err)
			return
		}
		writeJSON(w, http.StatusOK, library)
	}
}

const (
	teamDemos = `SELECT demo_id, team_number FROM team_demos($1, $2, $3, $4, $5, $6, NULL, $7)`
	// A season belongs to a team: it says nothing of the demos of the others.
	allDemos = `SELECT id AS demo_id, NULL::smallint AS team_number FROM demos
		WHERE $1::bigint IS NOT NULL AND can_see_demo(id, $2) AND match_type = ANY($3) AND map_name = $4
			AND $5::bigint IS NOT DISTINCT FROM $5 AND ($6::timestamptz IS NULL OR played_at >= $6)
		ORDER BY played_at DESC, id DESC LIMIT $7`
)

func load(ctx context.Context, pool *pgxpool.Pool, teamID int64, mapName string, everyone bool, filter demofilter.Filter) (Library, error) {
	library := Library{Names: map[string]string{}}
	demos := teamDemos
	if everyone {
		demos = allDemos
	}
	args := []any{teamID, access.FromContext(ctx).DemoFilter(), filter.Types, mapName, filter.SeasonID, filter.Since, filter.Latest}
	if err := pool.QueryRow(
		ctx,
		`WITH kept AS (`+demos+`)
		SELECT count(*), count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM demo_grenades g WHERE g.demo_id = k.demo_id AND g.throw_style IS NOT NULL))
		FROM (SELECT DISTINCT demo_id FROM kept) k`,
		args...,
	).Scan(&library.Matches, &library.Outdated); err != nil {
		return library, err
	}

	// A player of the team is one who was on its side in that round.
	rows, err := pool.Query(
		ctx,
		`WITH kept AS (`+demos+`)
		SELECT g.demo_id, g.number, g.round, d.played_at, CASE g.team WHEN 'attack' THEN 't' ELSE 'ct' END, g.steamid, g.thrown_seconds,
			g.kind, g.throw_style, coalesce(g.throw_strength, ''), g.crouched, g.steady, g.pitch, g.yaw,
			g.from_x, g.from_y, g.from_z, coalesce(g.thrown_callout, ''), g.landed_x, g.landed_y, g.landed_z, coalesce(g.landed_callout, '')
		FROM kept k
		JOIN demos d ON d.id = k.demo_id
		JOIN demo_rounds r ON r.demo_id = d.id
		JOIN demo_grenades g ON g.demo_id = d.id AND g.round = r.round
		WHERE g.throw_style IS NOT NULL AND g.landed_x IS NOT NULL
			AND (k.team_number IS NULL OR (r.t_team_number = k.team_number) = (g.team = 'attack'))`,
		args...,
	)
	if err != nil {
		return library, err
	}
	var (
		throws []Thrown
		thrown Thrown
	)
	if _, err := pgx.ForEachRow(rows, append([]any{
		&thrown.DemoID, &thrown.Number, &thrown.Round, &thrown.PlayedAt, &thrown.Side, &thrown.SteamID, &thrown.Seconds,
	}, thrown.fields()...), func() error {
		throws = append(throws, thrown)
		return nil
	}); err != nil {
		return library, err
	}
	library.Targets = Group(throws)

	rows, err = pool.Query(
		ctx,
		`WITH kept AS (`+demos+`)
		SELECT DISTINCT ON (p.value ->> 'steamid') p.value ->> 'steamid', p.value ->> 'name'
		FROM kept k JOIN demos d ON d.id = k.demo_id CROSS JOIN LATERAL jsonb_array_elements(d.players) AS p (value)
		ORDER BY p.value ->> 'steamid', d.played_at DESC`,
		args...,
	)
	if err != nil {
		return library, err
	}
	var id, name string
	_, err = pgx.ForEachRow(rows, []any{&id, &name}, func() error {
		library.Names[id] = name
		return nil
	})
	return library, err
}

// fields are where to read a lineup, in the order of the queries.
func (l *Lineup) fields() []any {
	return []any{
		&l.Kind, &l.Style, &l.Strength, &l.Crouched, &l.Steady, &l.Pitch, &l.Yaw,
		&l.From.X, &l.From.Y, &l.From.Z, &l.FromCallout, &l.Landed.X, &l.Landed.Y, &l.Landed.Z, &l.LandedCallout,
	}
}

// NewBookHandler lists the grenades a team chose, on every map.
func NewBookHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		saved := []Saved{}
		rows, err := pool.Query(
			r.Context(),
			`SELECT id::text, map_name, side, name, note, kind, throw_style, coalesce(throw_strength, ''), crouched, steady, pitch, yaw,
				from_x, from_y, from_z, from_callout, landed_x, landed_y, landed_z, landed_callout
			FROM team_grenades WHERE team_id = $1 ORDER BY map_name, side DESC, landed_callout, name, id`,
			pathID(r, "id"),
		)
		if err == nil {
			var grenade Saved
			_, err = pgx.ForEachRow(rows, append([]any{&grenade.ID, &grenade.MapName, &grenade.Side, &grenade.Name, &grenade.Note}, grenade.fields()...), func() error {
				saved = append(saved, grenade)
				return nil
			})
		}
		if err != nil {
			fail(w, "failed to load the grenades of the team", err)
			return
		}
		writeJSON(w, http.StatusOK, saved)
	}
}

// NewSaveHandler copies a grenade of a demo into the book of a team.
func NewSaveHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			DemoID string `json:"demoId"`
			Number int    `json:"number"`
			Name   string `json:"name"`
			Note   string `json:"note"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&body); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		body.Name, body.Note = strings.TrimSpace(body.Name), strings.TrimSpace(body.Note)
		demoID, err := strconv.ParseInt(body.DemoID, 10, 64)
		if err != nil || body.Name == "" || utf8.RuneCountInString(body.Name) > maxNameLength || utf8.RuneCountInString(body.Note) > maxNoteLength {
			http.Error(w, "a grenade of a demo and a name of 1 to 80 characters are required, and a note takes at most 300", http.StatusBadRequest)
			return
		}
		var id string
		err = pool.QueryRow(
			r.Context(),
			`INSERT INTO team_grenades (team_id, map_name, kind, side, name, note, throw_style, throw_strength, crouched, steady,
				from_x, from_y, from_z, from_callout, pitch, yaw, landed_x, landed_y, landed_z, landed_callout)
			SELECT $1::bigint, d.map_name, g.kind, CASE g.team WHEN 'attack' THEN 't' ELSE 'ct' END, $4::text, $5::text, g.throw_style, g.throw_strength,
				g.crouched, g.steady, g.from_x, g.from_y, g.from_z, coalesce(g.thrown_callout, ''), g.pitch, g.yaw,
				g.landed_x, g.landed_y, g.landed_z, coalesce(g.landed_callout, '')
			FROM demo_grenades g JOIN demos d ON d.id = g.demo_id
			WHERE g.demo_id = $2 AND g.number = $3 AND can_see_demo(d.id, $6) AND d.map_name IS NOT NULL
				AND g.throw_style IS NOT NULL AND g.landed_x IS NOT NULL
				AND (SELECT count(*) FROM team_grenades WHERE team_id = $1) < $7
			RETURNING id::text`,
			pathID(r, "id"), demoID, body.Number, body.Name, body.Note, access.FromContext(r.Context()).DemoFilter(), maxSaved,
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "grenade not found, or the book is full", http.StatusNotFound)
			return
		}
		if err != nil {
			fail(w, "failed to save the grenade", err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}
}

func NewDeleteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tag, err := pool.Exec(r.Context(), "DELETE FROM team_grenades WHERE id = $1 AND team_id = $2", pathID(r, "grenadeId"), pathID(r, "id"))
		switch {
		case err != nil:
			fail(w, "failed to delete the grenade", err)
		case tag.RowsAffected() == 0:
			http.Error(w, "grenade not found", http.StatusNotFound)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}

// pathID is 0, which nothing has, when the path holds no number.
func pathID(r *http.Request, name string) int64 {
	id, _ := strconv.ParseInt(r.PathValue(name), 10, 64)
	return id
}

func fail(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		log.Printf("failed to write a grenades response: %v", err)
	}
}
