// Package teams serves the views aggregated over a whole team: the coach
// dashboard and opponent scouting.
package teams

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/matchtype"
)

type Metrics struct {
	KPR    float64 `json:"kpr"`
	DPR    float64 `json:"dpr"`
	KAST   float64 `json:"kast"`
	Impact float64 `json:"impact"`
	ADR    float64 `json:"adr"`
}

type Record struct {
	Matches int `json:"matches"`
	Wins    int `json:"wins"`
	Losses  int `json:"losses"`
	Draws   int `json:"draws"`
}

type MapRecord struct {
	MapName string `json:"mapName"`
	Record
}

type PlayerLine struct {
	PlayerID   string  `json:"playerId"`
	PlayerName string  `json:"playerName"`
	Member     bool    `json:"member"`
	Matches    int     `json:"matches"`
	Metrics    Metrics `json:"metrics"`
}

type Dashboard struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Record Record `json:"record"`
	// Averages is null until the team has at least one demo.
	Averages *Metrics     `json:"averages"`
	Maps     []MapRecord  `json:"maps"`
	Players  []PlayerLine `json:"players"`
}

// demoFilter picks the demos behind the numbers of a team.
type demoFilter struct {
	types []string
	// viewer is the second argument of can_see_demo.
	viewer *int64
}

var errTeamNotFound = errors.New("team not found")

// NewDashboardHandler aggregates every demo affiliated to a team. Player
// stats only count the matches played with that team, unlike the career
// averages of the player profile.
func NewDashboardHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}

		types, err := matchtype.ParseFilter(r.URL.Query().Get("types"))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		dashboard, err := loadDashboard(r.Context(), pool, teamID, demoFilter{types, access.FromContext(r.Context()).DemoFilter()})
		if errors.Is(err, errTeamNotFound) {
			http.Error(w, "team not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("failed to load team dashboard: %v", err)
			http.Error(w, "failed to load team dashboard", http.StatusInternalServerError)
			return
		}
		writeJSON(w, dashboard)
	}
}

func loadDashboard(ctx context.Context, pool *pgxpool.Pool, teamID int64, filter demoFilter) (Dashboard, error) {
	name, err := loadTeamName(ctx, pool, teamID)
	if err != nil {
		return Dashboard{}, err
	}
	maps, err := loadMapRecords(ctx, pool, teamID, filter)
	if err != nil {
		return Dashboard{}, err
	}
	players, err := loadPlayerLines(ctx, pool, teamID, filter)
	if err != nil {
		return Dashboard{}, err
	}

	return Dashboard{
		ID:       strconv.FormatInt(teamID, 10),
		Name:     name,
		Record:   totalRecord(maps),
		Averages: averageMetrics(players),
		Maps:     maps,
		Players:  players,
	}, nil
}

func loadTeamName(ctx context.Context, pool *pgxpool.Pool, teamID int64) (string, error) {
	var name string
	err := pool.QueryRow(ctx, "SELECT name FROM teams WHERE id = $1", teamID).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", errTeamNotFound
	}
	return name, err
}

// MapRecords returns the results of a team on each map, over the demos the
// viewer can see.
func MapRecords(ctx context.Context, pool *pgxpool.Pool, teamID int64, viewer access.Viewer) ([]MapRecord, error) {
	types, err := matchtype.ParseFilter("")
	if err != nil {
		return nil, err
	}
	return loadMapRecords(ctx, pool, teamID, demoFilter{types, viewer.DemoFilter()})
}

func loadMapRecords(ctx context.Context, pool *pgxpool.Pool, teamID int64, filter demoFilter) ([]MapRecord, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT map_name, count(*), count(*) FILTER (WHERE own > other),
			count(*) FILTER (WHERE own < other), count(*) FILTER (WHERE own = other)
		FROM (
			SELECT coalesce(d.map_name, '') AS map_name,
				CASE a.team_number WHEN 2 THEN d.team_t_score ELSE d.team_ct_score END AS own,
				CASE a.team_number WHEN 2 THEN d.team_ct_score ELSE d.team_t_score END AS other
			FROM demo_team_affiliations a
			JOIN demos d ON d.id = a.demo_id
			WHERE a.team_id = $1 AND d.match_type = ANY($2) AND can_see_demo(d.id, $3)
		) AS results
		GROUP BY map_name
		ORDER BY count(*) DESC, map_name`,
		teamID, filter.types, filter.viewer,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	records := []MapRecord{}
	for rows.Next() {
		var record MapRecord
		if err := rows.Scan(&record.MapName, &record.Matches, &record.Wins, &record.Losses, &record.Draws); err != nil {
			return nil, err
		}
		records = append(records, record)
	}
	return records, rows.Err()
}

func loadPlayerLines(ctx context.Context, pool *pgxpool.Pool, teamID int64, filter demoFilter) ([]PlayerLine, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT ps.steamid::text,
			(array_agg(p.value ->> 'name' ORDER BY d.played_at DESC))[1],
			EXISTS(SELECT 1 FROM team_members tm WHERE tm.team_id = $1 AND tm.steamid = ps.steamid) AS member,
			count(*), avg(ps.kpr), avg(ps.dpr), avg(ps.kast), avg(ps.impact), avg(ps.adr)
		FROM demo_team_affiliations a
		JOIN demos d ON d.id = a.demo_id
		CROSS JOIN LATERAL jsonb_array_elements(d.players) AS p (value)
		JOIN player_stats ps ON ps.demo_id = d.id AND ps.steamid = (p.value ->> 'steamid')::bigint
		WHERE a.team_id = $1 AND d.match_type = ANY($2) AND can_see_demo(d.id, $3) AND (p.value ->> 'team_number')::int = a.team_number
		GROUP BY ps.steamid
		ORDER BY member DESC, avg(ps.adr) DESC`,
		teamID, filter.types, filter.viewer,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	players := []PlayerLine{}
	for rows.Next() {
		var line PlayerLine
		m := &line.Metrics
		if err := rows.Scan(&line.PlayerID, &line.PlayerName, &line.Member, &line.Matches, &m.KPR, &m.DPR, &m.KAST, &m.Impact, &m.ADR); err != nil {
			return nil, err
		}
		players = append(players, line)
	}
	return players, rows.Err()
}

func totalRecord(maps []MapRecord) Record {
	var total Record
	for _, m := range maps {
		total.Matches += m.Matches
		total.Wins += m.Wins
		total.Losses += m.Losses
		total.Draws += m.Draws
	}
	return total
}

// averageMetrics weighs each player by the matches they played, so a
// one-match substitute does not count as much as a regular.
func averageMetrics(players []PlayerLine) *Metrics {
	var sum Metrics
	var matches float64
	for _, player := range players {
		weight := float64(player.Matches)
		matches += weight
		sum.KPR += player.Metrics.KPR * weight
		sum.DPR += player.Metrics.DPR * weight
		sum.KAST += player.Metrics.KAST * weight
		sum.Impact += player.Metrics.Impact * weight
		sum.ADR += player.Metrics.ADR * weight
	}
	if matches == 0 {
		return nil
	}
	return &Metrics{
		KPR:    sum.KPR / matches,
		DPR:    sum.DPR / matches,
		KAST:   sum.KAST / matches,
		Impact: sum.Impact / matches,
		ADR:    sum.ADR / matches,
	}
}

func writeJSON(w http.ResponseWriter, payload any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		log.Printf("failed to write team response: %v", err)
	}
}
