package review

import (
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const (
	maxTextLength = 500
	maxShapes     = 20
	maxBodySize   = 1 << 14
	// maxNotes bounds what a list returns, latest first.
	maxNotes = 500
)

const (
	StatusToReview = "to_review"
	StatusSeen     = "seen"
	StatusFixed    = "fixed"
)

// Shape is drawn on the radar, in game coordinates: an arrow from a point to
// another, or a zone whose circle goes through the second point.
type Shape struct {
	Kind string  `json:"kind"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	ToX  float64 `json:"toX"`
	ToY  float64 `json:"toY"`
	// Lower is set for the lower level of a map that has two.
	Lower bool `json:"lower"`
}

type Note struct {
	ID       string    `json:"id"`
	TeamID   string    `json:"teamId"`
	TeamName string    `json:"teamName"`
	DemoID   string    `json:"demoId"`
	MapName  string    `json:"mapName"`
	PlayedAt time.Time `json:"playedAt"`
	Round    int       `json:"round"`
	Seconds  float64   `json:"seconds"`
	// AuthorName is empty for an administrator.
	AuthorName string `json:"authorName"`
	// PlayerID and PlayerName are empty when the note is for the whole team.
	PlayerID   string    `json:"playerId"`
	PlayerName string    `json:"playerName"`
	Text       string    `json:"text"`
	Shapes     []Shape   `json:"shapes"`
	Status     string    `json:"status"`
	CreatedAt  time.Time `json:"createdAt"`
	// CanReview lets the viewer change the status, and CanDelete remove it.
	CanReview bool `json:"canReview"`
	CanDelete bool `json:"canDelete"`
}

type noteInput struct {
	DemoID   string  `json:"demoId"`
	Round    int     `json:"round"`
	Seconds  float64 `json:"seconds"`
	PlayerID string  `json:"playerId"`
	Text     string  `json:"text"`
	Shapes   []Shape `json:"shapes"`
}

// A name comes from the latest demo the player is in, like everywhere else.
const playerName = `coalesce((
	SELECT p.value ->> 'name' FROM player_stats ps JOIN demos pd ON pd.id = ps.demo_id
	CROSS JOIN LATERAL jsonb_array_elements(pd.players) AS p (value)
	WHERE ps.steamid = %s AND p.value ->> 'steamid' = %s::text ORDER BY pd.played_at DESC LIMIT 1
), %s::text, '')`

func nameOf(column string) string {
	return strings.ReplaceAll(playerName, "%s", column)
}

// NewListHandler lists the notes of the teams of the viewer, on one demo with
// the demo parameter.
func NewListHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var demoID int64
		if raw := r.URL.Query().Get("demo"); raw != "" {
			var err error
			if demoID, err = strconv.ParseInt(raw, 10, 64); err != nil {
				http.Error(w, "invalid demo id", http.StatusBadRequest)
				return
			}
		}
		viewer := access.FromContext(r.Context())
		notes := []Note{}
		rows, err := pool.Query(
			r.Context(),
			`SELECT n.id::text, n.team_id::text, t.name, n.demo_id::text, coalesce(d.map_name, ''), d.played_at, n.round, n.seconds,
				`+nameOf("n.author_steamid")+`, coalesce(n.player_steamid::text, ''), `+nameOf("n.player_steamid")+`,
				n.text, n.shapes, n.status, n.created_at,
				$2 OR tm.role IN ('captain', 'coach') OR coalesce(n.player_steamid = $1, false),
				$2 OR tm.role IN ('captain', 'coach') OR coalesce(n.author_steamid = $1, false)
			FROM review_notes n
			JOIN teams t ON t.id = n.team_id
			JOIN demos d ON d.id = n.demo_id
			LEFT JOIN team_members tm ON tm.team_id = n.team_id AND tm.steamid = $1
			WHERE ($2 OR tm.role IS NOT NULL) AND can_see_demo(d.id, $3) AND ($4 = 0 OR n.demo_id = $4)
			ORDER BY n.created_at DESC, n.id DESC
			LIMIT $5`,
			viewer.SteamID, viewer.Admin, viewer.DemoFilter(), demoID, maxNotes,
		)
		if err == nil {
			notes, err = pgx.AppendRows(notes, rows, pgx.RowToStructByPos[Note])
		}
		if err != nil {
			fail(w, "failed to load the notes", err)
			return
		}
		writeJSON(w, http.StatusOK, notes)
	}
}

func (input *noteInput) validate() error {
	input.Text = strings.TrimSpace(input.Text)
	if input.Text == "" || utf8.RuneCountInString(input.Text) > maxTextLength {
		return errors.New("a note takes 1 to 500 characters")
	}
	if input.Seconds < 0 {
		return errors.New("seconds must not be negative")
	}
	if len(input.Shapes) > maxShapes {
		return errors.New("a drawing takes at most 20 shapes")
	}
	for _, shape := range input.Shapes {
		if shape.Kind != "arrow" && shape.Kind != "zone" {
			return errors.New("a shape is an arrow or a zone")
		}
		for _, value := range []float64{shape.X, shape.Y, shape.ToX, shape.ToY} {
			if math.Abs(value) > 1<<16 {
				return errors.New("a shape is outside of the map")
			}
		}
	}
	if input.Shapes == nil {
		input.Shapes = []Shape{}
	}
	return nil
}

// NewCreateHandler lets anyone with a role in the team leave a note on one of
// its demos.
func NewCreateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input noteInput
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		demoID, demoErr := strconv.ParseInt(input.DemoID, 10, 64)
		var playerID *int64
		if input.PlayerID != "" {
			parsed, err := strconv.ParseInt(input.PlayerID, 10, 64)
			if err != nil {
				http.Error(w, "invalid player id", http.StatusBadRequest)
				return
			}
			playerID = &parsed
		}
		if demoErr != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		if err := input.validate(); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		viewer := access.FromContext(r.Context())
		var author *int64
		if !viewer.Admin {
			author = &viewer.SteamID
		}
		var noteID string
		err := pool.QueryRow(
			r.Context(),
			`INSERT INTO review_notes (team_id, demo_id, round, seconds, author_steamid, player_steamid, text, shapes)
			SELECT da.team_id, da.demo_id, dr.round, $4::float8, $5::bigint, $6::bigint, $7::text, $8::jsonb
			FROM demo_access da
			JOIN teams t ON t.id = da.team_id AND t.owner_team_id IS NULL
			JOIN demo_rounds dr ON dr.demo_id = da.demo_id
			WHERE da.team_id = $1 AND da.demo_id = $2 AND dr.round = $3
				AND ($6::bigint IS NULL OR EXISTS (SELECT 1 FROM team_members WHERE team_id = $1 AND steamid = $6))
			RETURNING id::text`,
			pathID(r, "id"), demoID, input.Round, input.Seconds, author, playerID, input.Text, input.Shapes,
		).Scan(&noteID)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "the note must be on a demo of the team, for one of its players", http.StatusBadRequest)
			return
		}
		if err != nil {
			fail(w, "failed to save the note", err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": noteID})
	}
}

// isMine keeps the notes a viewer can act on: captains and coaches on all,
// others on the ones that name them in the given column.
func isMine(column string) string {
	return `($4 OR ` + column + ` = $3 OR EXISTS (
		SELECT 1 FROM team_members WHERE team_id = $2 AND steamid = $3 AND role IN ('captain', 'coach')
	))`
}

// NewStatusHandler lets the player concerned, or who manages the team, tell
// that a note was seen or that the mistake is gone.
func NewStatusHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Status string `json:"status"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if input.Status != StatusToReview && input.Status != StatusSeen && input.Status != StatusFixed {
			http.Error(w, "status must be to_review, seen or fixed", http.StatusBadRequest)
			return
		}
		change(w, r, pool, "UPDATE review_notes SET status = $5 WHERE id = $1 AND team_id = $2 AND "+isMine("player_steamid"), input.Status)
	}
}

func NewDeleteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		change(w, r, pool, "DELETE FROM review_notes WHERE id = $1 AND team_id = $2 AND "+isMine("author_steamid"))
	}
}

func change(w http.ResponseWriter, r *http.Request, pool *pgxpool.Pool, query string, args ...any) {
	viewer := access.FromContext(r.Context())
	args = append([]any{pathID(r, "noteId"), pathID(r, "id"), viewer.SteamID, viewer.Admin}, args...)
	tag, err := pool.Exec(r.Context(), query, args...)
	if err != nil {
		fail(w, "failed to change the note", err)
		return
	}
	if tag.RowsAffected() == 0 {
		http.Error(w, "note not found, or not yours to change", http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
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
		log.Printf("failed to write review response: %v", err)
	}
}
