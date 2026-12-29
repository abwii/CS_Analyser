// Package preparation follows a match from the day it is known to its
// debrief: the opponent, the veto, what to do on each side, and what came of
// it.
package preparation

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
	"github.com/wbach/cs-analyser/apps/api/internal/veto"
)

const (
	// More than three things to remember are none.
	maxInstructions      = 3
	maxInstructionLength = 200
	maxMapNameLength     = 64
	maxBodySize          = 1 << 14
)

// maxMaps is the number of maps a match can go to.
var maxMaps = map[veto.Format]int{veto.FormatBO1: 1, veto.FormatBO3: 3}

type Match struct {
	ID           string      `json:"id"`
	TeamID       string      `json:"teamId"`
	TeamName     string      `json:"teamName"`
	OpponentID   string      `json:"opponentId"`
	OpponentName string      `json:"opponentName"`
	ScheduledAt  time.Time   `json:"scheduledAt"`
	Format       veto.Format `json:"format"`
	VetoOrder    veto.Order  `json:"vetoOrder"`
	StartsVeto   bool        `json:"startsVeto"`
	Maps         []string    `json:"maps"`
	// SeasonID is empty outside of any season.
	SeasonID string `json:"seasonId"`
	// Role is what the viewer can do with the match.
	Role access.Role `json:"role"`
}

type matchInput struct {
	OpponentID  string      `json:"opponentId"`
	ScheduledAt time.Time   `json:"scheduledAt"`
	Format      veto.Format `json:"format"`
	VetoOrder   veto.Order  `json:"vetoOrder"`
	StartsVeto  bool        `json:"startsVeto"`
	Maps        []string    `json:"maps"`
	SeasonID    string      `json:"seasonId"`
}

type Instruction struct {
	Side string `json:"side"`
	Text string `json:"text"`
	// Followed is null until the debrief.
	Followed *bool `json:"followed"`
}

const selectMatch = `SELECT m.id::text, m.team_id::text, t.name, m.opponent_id::text, o.name, m.scheduled_at, m.format, m.veto_order,
		m.starts_veto, m.maps, coalesce(m.season_id::text, ''), CASE WHEN $2 THEN 'captain' ELSE tm.role END
	FROM team_matches m
	JOIN teams t ON t.id = m.team_id
	JOIN teams o ON o.id = m.opponent_id
	LEFT JOIN team_members tm ON tm.team_id = m.team_id AND tm.steamid = $1
	WHERE ($2 OR tm.role IS NOT NULL)`

// NewListHandler lists the matches of every team of the viewer, latest first.
func NewListHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		matches := []Match{}
		rows, err := pool.Query(r.Context(), selectMatch+" ORDER BY m.scheduled_at DESC, m.id DESC", viewer.SteamID, viewer.Admin)
		if err == nil {
			matches, err = pgx.AppendRows(matches, rows, pgx.RowToStructByPos[Match])
		}
		if err != nil {
			fail(w, "failed to load matches", err)
			return
		}
		writeJSON(w, http.StatusOK, matches)
	}
}

func (input *matchInput) validate() error {
	limit, ok := maxMaps[input.Format]
	if !ok {
		return veto.ErrInvalidFormat
	}
	if !input.VetoOrder.Valid() {
		return veto.ErrInvalidOrder
	}
	if input.ScheduledAt.IsZero() {
		return errors.New("the date of the match is required")
	}
	if len(input.Maps) > limit {
		return errors.New("too many maps for this format")
	}
	seen := map[string]bool{}
	for _, name := range input.Maps {
		if name == "" || len(name) > maxMapNameLength || seen[name] {
			return errors.New("maps must be named once each")
		}
		seen[name] = true
	}
	if input.Maps == nil {
		input.Maps = []string{}
	}
	return nil
}

func readInput(w http.ResponseWriter, r *http.Request) (input matchInput, opponentID int64, ok bool) {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return input, 0, false
	}
	opponentID, err := strconv.ParseInt(input.OpponentID, 10, 64)
	if err != nil {
		http.Error(w, "choose an opponent", http.StatusBadRequest)
		return input, 0, false
	}
	if err := input.validate(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return input, 0, false
	}
	return input, opponentID, true
}

const unknownOpponent = "the opponent must be one that the team follows"

// followed restricts opponents to those of the team. Administrators may pit
// any two teams.
const followed = `EXISTS (SELECT 1 FROM teams o WHERE o.id = $1 AND o.id <> $2 AND (o.owner_team_id = $2 OR $3))`

// ownSeason drops a season that is not one of the team.
const ownSeason = `(SELECT s.id FROM seasons s WHERE s.id::text = $9 AND s.team_id = $2)`

func NewCreateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		input, opponentID, ok := readInput(w, r)
		if !ok {
			return
		}
		var id string
		err := pool.QueryRow(
			r.Context(),
			`INSERT INTO team_matches (opponent_id, team_id, scheduled_at, format, veto_order, starts_veto, maps, season_id)
			SELECT $1::bigint, $2::bigint, $4::timestamptz, $5::text, $6::text, $7::boolean, $8::text[], `+ownSeason+` WHERE `+followed+` RETURNING id::text`,
			opponentID, teamID(r), access.FromContext(r.Context()).Admin,
			input.ScheduledAt, input.Format, input.VetoOrder, input.StartsVeto, input.Maps, input.SeasonID,
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, unknownOpponent, http.StatusBadRequest)
			return
		}
		if err != nil {
			fail(w, "failed to create the match", err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}
}

func NewUpdateHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return withMatch(func(w http.ResponseWriter, r *http.Request, matchID int64) {
		input, opponentID, ok := readInput(w, r)
		if !ok {
			return
		}
		tag, err := pool.Exec(
			r.Context(),
			`UPDATE team_matches SET opponent_id = $1, scheduled_at = $4, format = $5, veto_order = $6, starts_veto = $7, maps = $8, season_id = `+ownSeason+`
			WHERE id = $10 AND team_id = $2 AND (opponent_id = $1 OR `+followed+`)`,
			opponentID, teamID(r), access.FromContext(r.Context()).Admin,
			input.ScheduledAt, input.Format, input.VetoOrder, input.StartsVeto, input.Maps, input.SeasonID, matchID,
		)
		if err != nil {
			fail(w, "failed to update the match", err)
			return
		}
		if tag.RowsAffected() == 0 {
			http.Error(w, "match not found, or "+unknownOpponent, http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}

func NewDeleteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return withMatch(func(w http.ResponseWriter, r *http.Request, matchID int64) {
		if _, err := pool.Exec(r.Context(), "DELETE FROM team_matches WHERE id = $1 AND team_id = $2", matchID, teamID(r)); err != nil {
			fail(w, "failed to delete the match", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}

// NewInstructionsHandler replaces the instructions of a match.
func NewInstructionsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return withMatch(func(w http.ResponseWriter, r *http.Request, matchID int64) {
		var instructions []Instruction
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&instructions); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		perSide := map[string]int{}
		for i := range instructions {
			instruction := &instructions[i]
			instruction.Text = strings.TrimSpace(instruction.Text)
			perSide[instruction.Side]++
			switch {
			case instruction.Side != matchdata.T && instruction.Side != matchdata.CT:
				http.Error(w, "side must be t or ct", http.StatusBadRequest)
				return
			case instruction.Text == "" || utf8.RuneCountInString(instruction.Text) > maxInstructionLength:
				http.Error(w, "an instruction takes 1 to 200 characters", http.StatusBadRequest)
				return
			case perSide[instruction.Side] > maxInstructions:
				http.Error(w, "at most 3 instructions per side", http.StatusBadRequest)
				return
			}
		}

		err := pgx.BeginFunc(r.Context(), pool, func(tx pgx.Tx) error {
			// Lock the match, so that two people saving at once do not mix.
			if err := tx.QueryRow(r.Context(), "SELECT id FROM team_matches WHERE id = $1 AND team_id = $2 FOR UPDATE", matchID, teamID(r)).Scan(&matchID); err != nil {
				return err
			}
			if _, err := tx.Exec(r.Context(), "DELETE FROM team_match_instructions WHERE match_id = $1", matchID); err != nil {
				return err
			}
			position := map[string]int{}
			for _, instruction := range instructions {
				position[instruction.Side]++
				if _, err := tx.Exec(
					r.Context(),
					"INSERT INTO team_match_instructions (match_id, side, position, text, followed) VALUES ($1, $2, $3, $4, $5)",
					matchID, instruction.Side, position[instruction.Side], instruction.Text, instruction.Followed,
				); err != nil {
					return err
				}
			}
			return nil
		})
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "match not found", http.StatusNotFound)
			return
		}
		if err != nil {
			fail(w, "failed to save the instructions", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}

func loadInstructions(ctx context.Context, pool *pgxpool.Pool, matchID int64) ([]Instruction, error) {
	rows, err := pool.Query(ctx, "SELECT side, text, followed FROM team_match_instructions WHERE match_id = $1 ORDER BY side DESC, position", matchID)
	if err != nil {
		return nil, err
	}
	return pgx.AppendRows([]Instruction{}, rows, pgx.RowToStructByPos[Instruction])
}

// teamID is the id of the path, which the guard has already read.
func teamID(r *http.Request) int64 {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	return id
}

func withMatch(next func(w http.ResponseWriter, r *http.Request, matchID int64)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		matchID, err := strconv.ParseInt(r.PathValue("matchId"), 10, 64)
		if err != nil {
			http.Error(w, "invalid match id", http.StatusBadRequest)
			return
		}
		next(w, r, matchID)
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
		log.Printf("failed to write match response: %v", err)
	}
}
