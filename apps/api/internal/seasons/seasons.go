// Package seasons files the matches of a team by competition.
package seasons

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
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
)

const (
	maxNameLength   = 60
	maxBodySize     = 1 << 12
	dateLayout      = "2006-01-02"
	uniqueViolation = "23505"
)

type Season struct {
	ID string `json:"id"`
	// TeamID is the team itself, never an opponent it follows.
	TeamID      string `json:"teamId"`
	Competition string `json:"competition"`
	Name        string `json:"name"`
	// Dates are days, such as 2026-01-31.
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
	// Matches counts the demos of the season, whoever played them.
	Matches int `json:"matches"`
}

type seasonInput struct {
	Competition string `json:"competition"`
	Name        string `json:"name"`
	StartsOn    string `json:"startsOn"`
	EndsOn      string `json:"endsOn"`
	// Fill files the officials the team played over these dates, those that are
	// in no season yet.
	Fill bool `json:"fill"`
}

// Match is a demo of the season the team played in.
type Match struct {
	DemoID        string    `json:"demoId"`
	MapName       string    `json:"mapName"`
	PlayedAt      time.Time `json:"playedAt"`
	OwnScore      int       `json:"ownScore"`
	OpponentScore int       `json:"opponentScore"`
	// Opponent is empty when nobody tagged it.
	Opponent string `json:"opponent"`
}

type Report struct {
	Season
	Results []Match `json:"results"`
}

const selectSeasons = `SELECT s.id::text, s.team_id::text, s.competition, s.name, to_char(s.starts_on, 'YYYY-MM-DD'), to_char(s.ends_on, 'YYYY-MM-DD'),
		(SELECT count(*)::int FROM demo_seasons ds WHERE ds.season_id = s.id)
	FROM seasons s
	WHERE s.team_id = (SELECT coalesce(owner_team_id, id) FROM teams WHERE id = $1)`

// NewListHandler lists the seasons of a team, or of the one that follows it,
// latest first.
func NewListHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rows, err := pool.Query(r.Context(), selectSeasons+" ORDER BY s.starts_on DESC, s.id DESC", pathID(r, "id"))
		seasons := []Season{}
		if err == nil {
			seasons, err = pgx.AppendRows(seasons, rows, pgx.RowToStructByPos[Season])
		}
		if err != nil {
			fail(w, "failed to load the seasons", err)
			return
		}
		writeJSON(w, http.StatusOK, seasons)
	}
}

// NewReportHandler returns a season with the results of the team.
func NewReportHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, teamID, seasonID := r.Context(), pathID(r, "id"), pathID(r, "seasonId")
		var report Report
		rows, err := pool.Query(ctx, selectSeasons+" AND s.id = $2", teamID, seasonID)
		if err == nil {
			report.Season, err = pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Season])
		}
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "season not found", http.StatusNotFound)
			return
		}
		if err == nil {
			report.Results, err = loadResults(ctx, pool, teamID, seasonID)
		}
		if err != nil {
			fail(w, "failed to load the season", err)
			return
		}
		writeJSON(w, http.StatusOK, report)
	}
}

func loadResults(ctx context.Context, pool *pgxpool.Pool, teamID, seasonID int64) ([]Match, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT d.id::text, coalesce(d.map_name, ''), d.played_at,
			CASE a.team_number WHEN 2 THEN d.team_t_score ELSE d.team_ct_score END,
			CASE a.team_number WHEN 2 THEN d.team_ct_score ELSE d.team_t_score END,
			coalesce((
				SELECT min(t.name) FROM demo_team_affiliations b JOIN teams t ON t.id = b.team_id
				WHERE b.demo_id = d.id AND b.team_number <> a.team_number AND (t.owner_team_id = $1 OR t.id = (SELECT owner_team_id FROM teams WHERE id = $1))
			), '')
		FROM team_demos($1, $2, $3, '', $4, NULL, NULL, 0) a
		JOIN demos d ON d.id = a.demo_id
		ORDER BY d.played_at DESC, d.id DESC`,
		teamID, access.FromContext(ctx).DemoFilter(), demofilter.All().Types, seasonID,
	)
	if err != nil {
		return nil, err
	}
	return pgx.AppendRows([]Match{}, rows, pgx.RowToStructByPos[Match])
}

// parse returns the days of the season.
func (input *seasonInput) parse() (starts, ends time.Time, err error) {
	input.Competition, input.Name = strings.TrimSpace(input.Competition), strings.TrimSpace(input.Name)
	if input.Competition == "" || utf8.RuneCountInString(input.Competition) > maxNameLength || utf8.RuneCountInString(input.Name) > maxNameLength {
		return starts, ends, errors.New("a competition takes 1 to 60 characters, and its season up to 60")
	}
	starts, startErr := time.Parse(dateLayout, input.StartsOn)
	ends, endErr := time.Parse(dateLayout, input.EndsOn)
	if startErr != nil || endErr != nil {
		return starts, ends, errors.New("both dates are required")
	}
	if ends.Before(starts) {
		return starts, ends, errors.New("the season must end after it starts")
	}
	return starts, ends, nil
}

// NewSaveHandler creates a season, or changes the one named in the path.
func NewSaveHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input seasonInput
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		starts, ends, err := input.parse()
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		ctx, teamID, create := r.Context(), pathID(r, "id"), r.PathValue("seasonId") == ""
		var id int64
		err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			var row pgx.Row
			if create {
				// Seasons belong to teams, not to the opponents they follow.
				row = tx.QueryRow(
					ctx,
					`INSERT INTO seasons (team_id, competition, name, starts_on, ends_on)
					SELECT id, $2::text, $3::text, $4::date, $5::date FROM teams WHERE id = $1 AND owner_team_id IS NULL RETURNING id`,
					teamID, input.Competition, input.Name, starts, ends,
				)
			} else {
				row = tx.QueryRow(
					ctx,
					"UPDATE seasons SET competition = $3, name = $4, starts_on = $5, ends_on = $6 WHERE id = $2 AND team_id = $1 RETURNING id",
					teamID, pathID(r, "seasonId"), input.Competition, input.Name, starts, ends,
				)
			}
			if err := row.Scan(&id); err != nil || !input.Fill {
				return err
			}
			_, err := tx.Exec(
				ctx,
				`INSERT INTO demo_seasons (demo_id, season_id)
				SELECT DISTINCT d.id, $2::bigint
				FROM demo_team_affiliations a
				JOIN demos d ON d.id = a.demo_id
				JOIN demo_access da ON da.demo_id = d.id AND da.team_id = a.team_id
				WHERE a.team_id = $1 AND d.match_type = 'official' AND d.played_at >= $3::date AND d.played_at < $4::date + 1
					AND NOT EXISTS (SELECT 1 FROM demo_seasons ds JOIN seasons s ON s.id = ds.season_id WHERE ds.demo_id = d.id AND s.team_id = $1)`,
				teamID, id, starts, ends,
			)
			return err
		})
		var conflict *pgconn.PgError
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			http.Error(w, "season not found", http.StatusNotFound)
		case errors.As(err, &conflict) && conflict.Code == uniqueViolation:
			http.Error(w, "this season already exists", http.StatusConflict)
		case err != nil:
			fail(w, "failed to save the season", err)
		case create:
			writeJSON(w, http.StatusCreated, map[string]string{"id": strconv.FormatInt(id, 10)})
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}

// NewDeleteHandler removes a season. Its matches stay, outside of any season.
func NewDeleteHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, err := pool.Exec(r.Context(), "DELETE FROM seasons WHERE id = $1 AND team_id = $2", pathID(r, "seasonId"), pathID(r, "id")); err != nil {
			fail(w, "failed to delete the season", err)
			return
		}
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
		log.Printf("failed to write season response: %v", err)
	}
}
