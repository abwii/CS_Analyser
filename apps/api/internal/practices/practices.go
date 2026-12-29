// Package practices plans the practices of a team, and tells afterwards whether
// what was planned was worked on.
package practices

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
	"github.com/wbach/cs-analyser/apps/api/internal/teamwork"
)

const (
	maxNameLength   = 100
	maxGoalLength   = 200
	maxDetailLength = 1000
	maxParts        = 20
	maxMinutes      = 240
	maxBodySize     = 1 << 16
)

// Practice is one of a team of the viewer.
type Practice struct {
	ID          string    `json:"id"`
	TeamID      string    `json:"teamId"`
	TeamName    string    `json:"teamName"`
	ScheduledAt time.Time `json:"scheduledAt"`
	Opponent    string    `json:"opponent"`
	MapName     string    `json:"mapName"`
	Goal        string    `json:"goal"`
	// Measure is empty when the goal is only a sentence.
	Measure teamwork.ID `json:"measure"`
	Coming  int         `json:"coming"`
	// Answer is the one of the viewer, empty until they gave it.
	Answer string `json:"answer"`
	// Role is what the viewer can do with the practice.
	Role access.Role `json:"role"`
}

// Part is a step of a practice.
type Part struct {
	Title   string `json:"title"`
	Detail  string `json:"detail"`
	Minutes int    `json:"minutes"`
	// StratID is set when the part is about a strat of the book.
	StratID string `json:"stratId"`
}

type input struct {
	ScheduledAt time.Time   `json:"scheduledAt"`
	Opponent    string      `json:"opponent"`
	MapName     string      `json:"mapName"`
	Goal        string      `json:"goal"`
	Measure     teamwork.ID `json:"measure"`
	Program     []Part      `json:"program"`
}

const selectPractice = `SELECT p.id::text, p.team_id::text, t.name, p.scheduled_at, p.opponent, p.map_name, p.goal, p.measure,
		(SELECT count(*) FROM practice_presence pp WHERE pp.practice_id = p.id AND pp.answer = 'yes'),
		coalesce((SELECT pp.answer FROM practice_presence pp WHERE pp.practice_id = p.id AND pp.steamid = $1), ''),
		CASE WHEN $2 THEN 'captain' ELSE tm.role END
	FROM practices p
	JOIN teams t ON t.id = p.team_id
	LEFT JOIN team_members tm ON tm.team_id = p.team_id AND tm.steamid = $1
	WHERE ($2 OR tm.role IS NOT NULL)`

// NewListHandler lists the practices of every team of the viewer, latest first.
func NewListHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		practices := []Practice{}
		rows, err := pool.Query(r.Context(), selectPractice+" ORDER BY p.scheduled_at DESC, p.id DESC", viewer.SteamID, viewer.Admin)
		if err == nil {
			practices, err = pgx.AppendRows(practices, rows, pgx.RowToStructByPos[Practice])
		}
		if err != nil {
			fail(w, "failed to load the practices", err)
			return
		}
		writeJSON(w, http.StatusOK, practices)
	}
}

func (i *input) validate() error {
	i.Opponent, i.Goal = strings.TrimSpace(i.Opponent), strings.TrimSpace(i.Goal)
	switch {
	case i.ScheduledAt.IsZero():
		return errors.New("the date of the practice is required")
	case utf8.RuneCountInString(i.Opponent) > maxNameLength || len(i.MapName) > maxNameLength:
		return errors.New("a name is too long")
	case utf8.RuneCountInString(i.Goal) > maxGoalLength:
		return errors.New("a goal takes up to 200 characters")
	case i.Measure != "" && !slices.Contains(teamwork.IDs(), i.Measure):
		return errors.New("unknown measure")
	case len(i.Program) > maxParts:
		return errors.New("a practice takes up to 20 parts")
	}
	for n := range i.Program {
		part := &i.Program[n]
		part.Title = strings.TrimSpace(part.Title)
		switch {
		case part.Title == "" || utf8.RuneCountInString(part.Title) > maxNameLength:
			return errors.New("each part needs a title of up to 100 characters")
		case utf8.RuneCountInString(part.Detail) > maxDetailLength:
			return errors.New("the detail of a part takes up to 1000 characters")
		case part.Minutes < 0 || part.Minutes > maxMinutes:
			return errors.New("a part takes up to 240 minutes")
		}
	}
	if i.Program == nil {
		i.Program = []Part{}
	}
	return nil
}

func read(w http.ResponseWriter, r *http.Request) (wanted input, ok bool) {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&wanted); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return wanted, false
	}
	if err := wanted.validate(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return wanted, false
	}
	return wanted, true
}

func NewCreateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		wanted, ok := read(w, r)
		if !ok {
			return
		}
		var id string
		// An opponent is a team too, but it does not practise here.
		err := pool.QueryRow(
			r.Context(),
			`INSERT INTO practices (team_id, scheduled_at, opponent, map_name, goal, measure, program)
			SELECT id, $2, $3, $4, $5, $6, $7 FROM teams WHERE id = $1 AND owner_team_id IS NULL RETURNING id::text`,
			pathID(r, "id"), wanted.ScheduledAt, wanted.Opponent, wanted.MapName, wanted.Goal, wanted.Measure, wanted.Program,
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "practices are planned for your own team", http.StatusBadRequest)
			return
		}
		if err != nil {
			fail(w, "failed to plan the practice", err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}
}

func NewUpdateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		wanted, ok := read(w, r)
		if !ok {
			return
		}
		tag, err := pool.Exec(
			r.Context(),
			`UPDATE practices SET scheduled_at = $3, opponent = $4, map_name = $5, goal = $6, measure = $7, program = $8
			WHERE id = $1 AND team_id = $2`,
			pathID(r, "practiceId"), pathID(r, "id"), wanted.ScheduledAt, wanted.Opponent, wanted.MapName, wanted.Goal, wanted.Measure, wanted.Program,
		)
		done(w, tag.RowsAffected(), "failed to save the practice", err)
	}
}

func NewDeleteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tag, err := pool.Exec(r.Context(), "DELETE FROM practices WHERE id = $1 AND team_id = $2", pathID(r, "practiceId"), pathID(r, "id"))
		done(w, tag.RowsAffected(), "failed to delete the practice", err)
	}
}

type presenceInput struct {
	// PlayerID is empty for the viewer. Captains and coaches answer for others.
	PlayerID string `json:"playerId"`
	Answer   string `json:"answer"`
}

// NewPresenceHandler tells who comes.
func NewPresenceHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var wanted presenceInput
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&wanted); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if !slices.Contains([]string{"yes", "maybe", "no"}, wanted.Answer) {
			http.Error(w, "the answer is yes, maybe or no", http.StatusBadRequest)
			return
		}
		viewer := access.FromContext(r.Context())
		steamID := viewer.SteamID
		if wanted.PlayerID != "" {
			id, err := strconv.ParseInt(wanted.PlayerID, 10, 64)
			if err != nil {
				http.Error(w, "invalid player id", http.StatusBadRequest)
				return
			}
			steamID = id
		}
		if steamID != viewer.SteamID {
			role, err := access.TeamRole(r.Context(), pool, viewer, pathID(r, "id"))
			if err != nil {
				fail(w, "failed to check access", err)
				return
			}
			if !role.CanManage() {
				http.Error(w, "only captains and coaches answer for others", http.StatusForbidden)
				return
			}
		}
		tag, err := pool.Exec(
			r.Context(),
			`INSERT INTO practice_presence (practice_id, steamid, answer)
			SELECT p.id, tm.steamid, $4 FROM practices p JOIN team_members tm ON tm.team_id = p.team_id
			WHERE p.id = $1 AND p.team_id = $2 AND tm.steamid = $3
			ON CONFLICT (practice_id, steamid) DO UPDATE SET answer = excluded.answer`,
			pathID(r, "practiceId"), pathID(r, "id"), steamID, wanted.Answer,
		)
		done(w, tag.RowsAffected(), "failed to save the answer", err)
	}
}

// pathID is 0, which nothing has, when the path holds no number.
func pathID(r *http.Request, name string) int64 {
	id, _ := strconv.ParseInt(r.PathValue(name), 10, 64)
	return id
}

func done(w http.ResponseWriter, changed int64, message string, err error) {
	switch {
	case err != nil:
		fail(w, message, err)
	case changed == 0:
		http.Error(w, "practice not found", http.StatusNotFound)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func fail(w http.ResponseWriter, message string, err error) {
	log.Printf("%s: %v", message, err)
	http.Error(w, message, http.StatusInternalServerError)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		log.Printf("failed to write a practice: %v", err)
	}
}
