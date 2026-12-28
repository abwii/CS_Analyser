package progress

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	maxBodySize = 1 << 12
	maxTarget   = 5000
	// foreignKeyViolation is what Postgres answers for a player of no team.
	foreignKeyViolation = "23503"
)

type State string

const (
	// Waiting is a goal without enough matches since it was set.
	Waiting    State = "waiting"
	InProgress State = "in_progress"
	Reached    State = "reached"
	Missed     State = "missed"
)

// Goal is a value to reach by a given day.
type Goal struct {
	ID        string    `json:"id"`
	Stat      string    `json:"stat"`
	Target    float64   `json:"target"`
	DueOn     time.Time `json:"dueOn"`
	CreatedAt time.Time `json:"createdAt"`
	State     State     `json:"state"`
	// Trend compares the matches played since the goal was set with those
	// before.
	Trend Trend `json:"trend"`
}

// check measures a goal on the matches played between the day it was set and
// its deadline.
func (g *Goal) check(statistic Statistic, now time.Time) {
	end := g.DueOn.AddDate(0, 0, 1)
	before, since := []Point{}, []Point{}
	of := 0
	for _, point := range statistic.Points {
		switch {
		case point.PlayedAt.Before(g.CreatedAt):
			before = append(before, point)
		case point.PlayedAt.Before(end):
			since = append(since, point)
			of += point.Of
		}
	}
	g.Trend = statistic.compare(before, since)
	over := !now.Before(end)
	reached := g.Trend.Now != nil && (*g.Trend.Now == g.Target || (*g.Trend.Now > g.Target) == statistic.HigherIsBetter)
	switch {
	case of >= statistic.MinSample && reached:
		g.State = Reached
	case over:
		g.State = Missed
	case of < statistic.MinSample:
		g.State = Waiting
	default:
		g.State = InProgress
	}
}

func loadGoals(ctx context.Context, pool *pgxpool.Pool, teamID int64, steamID *int64, statistics []Statistic) ([]Goal, error) {
	goals := []Goal{}
	rows, err := pool.Query(
		ctx,
		`SELECT id::text, stat, target, due_on, created_at FROM goals
		WHERE team_id = $1 AND steamid IS NOT DISTINCT FROM $2 ORDER BY due_on DESC, id DESC`,
		teamID, steamID,
	)
	if err != nil {
		return nil, err
	}
	var goal Goal
	_, err = pgx.ForEachRow(rows, []any{&goal.ID, &goal.Stat, &goal.Target, &goal.DueOn, &goal.CreatedAt}, func() error {
		at := slices.IndexFunc(statistics, func(s Statistic) bool { return s.ID == goal.Stat })
		// A statistic that no longer exists cannot be followed.
		if at >= 0 {
			checked := goal
			checked.check(statistics[at], time.Now())
			goals = append(goals, checked)
		}
		return nil
	})
	return goals, err
}

// NewCreateGoalHandler sets a goal for the team, or for one of its players.
func NewCreateGoalHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			PlayerID string  `json:"playerId"`
			Stat     string  `json:"stat"`
			Target   float64 `json:"target"`
			DueOn    string  `json:"dueOn"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		known, steamID := teamStatistics(), (*int64)(nil)
		if input.PlayerID != "" {
			parsed, err := strconv.ParseInt(input.PlayerID, 10, 64)
			if err != nil {
				http.Error(w, "invalid player id", http.StatusBadRequest)
				return
			}
			known, steamID = playerStatistics(), &parsed
		}
		dueOn, err := time.Parse(time.DateOnly, input.DueOn)
		switch {
		case !slices.ContainsFunc(known, func(s Statistic) bool { return s.ID == input.Stat }):
			http.Error(w, "unknown statistic", http.StatusBadRequest)
			return
		case math.IsNaN(input.Target) || input.Target < 0 || input.Target > maxTarget:
			http.Error(w, "the target must be a positive number", http.StatusBadRequest)
			return
		// The day may already be over somewhere else.
		case err != nil || dueOn.Before(time.Now().AddDate(0, 0, -2)):
			http.Error(w, "choose a deadline to come", http.StatusBadRequest)
			return
		}
		var id string
		err = pool.QueryRow(
			r.Context(), "INSERT INTO goals (team_id, steamid, stat, target, due_on) VALUES ($1, $2, $3, $4, $5) RETURNING id::text",
			pathID(r, "id"), steamID, input.Stat, input.Target, dueOn,
		).Scan(&id)
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == foreignKeyViolation {
			http.Error(w, "this player is not in the team", http.StatusBadRequest)
			return
		}
		if err != nil {
			fail(w, "failed to save the goal", err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}
}

func NewDeleteGoalHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tag, err := pool.Exec(r.Context(), "DELETE FROM goals WHERE id = $1 AND team_id = $2", pathID(r, "goalId"), pathID(r, "id"))
		switch {
		case err != nil:
			fail(w, "failed to delete the goal", err)
		case tag.RowsAffected() == 0:
			http.Error(w, "goal not found", http.StatusNotFound)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}
