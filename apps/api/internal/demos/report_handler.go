package demos

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

// ScoreboardPlayer is a line of the scoreboard. The rates are nil for a demo
// parsed before they were recorded.
type ScoreboardPlayer struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Kills and assists leave out teammates, like the game does.
	Kills         int      `json:"kills"`
	Deaths        int      `json:"deaths"`
	Assists       int      `json:"assists"`
	OpeningKills  int      `json:"openingKills"`
	OpeningDeaths int      `json:"openingDeaths"`
	ADR           *float64 `json:"adr"`
	KAST          *float64 `json:"kast"`
	Rating        *float64 `json:"rating"`
}

// ReportSide is a team, named by the side it ended the match on.
type ReportSide struct {
	Number  int                `json:"number"`
	Score   int                `json:"score"`
	Teams   []DemoTeam         `json:"teams"`
	Players []ScoreboardPlayer `json:"players"`
}

type Report struct {
	MapName   string    `json:"mapName"`
	PlayedAt  time.Time `json:"playedAt"`
	MatchType string    `json:"matchType"`
	// Replay is false for a demo parsed before replays existed.
	Replay bool         `json:"replay"`
	Sides  []ReportSide `json:"sides"`
	Rounds []Round      `json:"rounds"`
}

// NewReportHandler sums up a match: who played it and how each round ended.
func NewReportHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		report, err := loadReport(r.Context(), pool, access.FromContext(r.Context()), demoID)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "demo not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("failed to load the match: %v", err)
			http.Error(w, "failed to load the match", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(report); err != nil {
			log.Printf("failed to write the match: %v", err)
		}
	}
}

func loadReport(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, demoID int64) (Report, error) {
	var report Report
	var scoreT, scoreCT int
	err := pool.QueryRow(
		ctx,
		`SELECT coalesce(map_name, ''), played_at, match_type, replay_key IS NOT NULL, team_t_score, team_ct_score
		FROM demos WHERE id = $1`,
		demoID,
	).Scan(&report.MapName, &report.PlayedAt, &report.MatchType, &report.Replay, &scoreT, &scoreCT)
	if err != nil {
		return report, err
	}
	if report.Rounds, err = loadRounds(ctx, pool, demoID); err != nil {
		return report, err
	}

	players, err := loadScoreboard(ctx, pool, demoID)
	if err != nil {
		return report, err
	}
	tagged := []Demo{{ID: strconv.FormatInt(demoID, 10), T: DemoSide{Teams: []DemoTeam{}}, CT: DemoSide{Teams: []DemoTeam{}}}}
	if err := attachTeams(ctx, pool, viewer, tagged); err != nil {
		return report, err
	}
	report.Sides = []ReportSide{
		{Number: teamNumberT, Score: scoreT, Teams: tagged[0].T.Teams, Players: players[teamNumberT]},
		{Number: teamNumberCT, Score: scoreCT, Teams: tagged[0].CT.Teams, Players: players[teamNumberCT]},
	}
	for i, side := range report.Sides {
		if side.Players == nil {
			report.Sides[i].Players = []ScoreboardPlayer{}
		}
		sort.SliceStable(side.Players, func(a, b int) bool {
			if side.Players[a].Kills != side.Players[b].Kills {
				return side.Players[a].Kills > side.Players[b].Kills
			}
			return side.Players[a].Deaths < side.Players[b].Deaths
		})
	}
	return report, nil
}

func loadScoreboard(ctx context.Context, pool *pgxpool.Pool, demoID int64) (map[int][]ScoreboardPlayer, error) {
	rows, err := pool.Query(
		ctx,
		`WITH opening AS (
			SELECT DISTINCT ON (k.round) k.attacker_steamid, k.victim_steamid
			FROM demo_kills k JOIN demo_rounds r ON r.demo_id = k.demo_id AND r.round = k.round
			WHERE k.demo_id = $1 AND k.attacker_team <> k.victim_team AND k.seconds <= r.duration_seconds
			ORDER BY k.round, k.seconds, k.number
		), total AS (
			SELECT count(*) AS rounds FROM demo_rounds WHERE demo_id = $1
		)
		SELECT p.steamid::text, p.name, p.team_number,
			(SELECT count(*) FROM demo_kills WHERE demo_id = $1 AND attacker_steamid = p.steamid AND attacker_team <> victim_team),
			(SELECT count(*) FROM demo_kills WHERE demo_id = $1 AND victim_steamid = p.steamid),
			(SELECT count(*) FROM demo_kills k JOIN demo_player_rounds a ON a.demo_id = k.demo_id AND a.round = k.round AND a.steamid = k.assister_steamid
				WHERE k.demo_id = $1 AND k.assister_steamid = p.steamid AND a.team <> k.victim_team),
			(SELECT count(*) FROM opening WHERE attacker_steamid = p.steamid),
			(SELECT count(*) FROM opening WHERE victim_steamid = p.steamid),
			s.adr, s.kast, total.rounds
		FROM demos d
		CROSS JOIN total
		CROSS JOIN LATERAL jsonb_to_recordset(d.players) AS p (steamid bigint, name text, team_number int)
		LEFT JOIN player_stats s ON s.demo_id = d.id AND s.steamid = p.steamid
		WHERE d.id = $1
		ORDER BY p.name`,
		demoID,
	)
	if err != nil {
		return nil, err
	}
	players := map[int][]ScoreboardPlayer{}
	var (
		player         ScoreboardPlayer
		number, rounds int
	)
	_, err = pgx.ForEachRow(rows, []any{
		&player.ID, &player.Name, &number, &player.Kills, &player.Deaths, &player.Assists,
		&player.OpeningKills, &player.OpeningDeaths, &player.ADR, &player.KAST, &rounds,
	}, func() error {
		line := player
		if rounds > 0 && line.ADR != nil && line.KAST != nil {
			value := rating(line, float64(rounds))
			line.Rating = &value
		}
		players[number] = append(players[number], line)
		return nil
	})
	return players, err
}

// rating follows the public approximation of the HLTV 2.0 rating: an average
// player gets about 1.
func rating(player ScoreboardPlayer, rounds float64) float64 {
	kills, deaths, assists := float64(player.Kills)/rounds, float64(player.Deaths)/rounds, float64(player.Assists)/rounds
	impact := 2.13*kills + 0.42*assists - 0.41
	return max(0, 0.0073**player.KAST+0.3591*kills-0.5329*deaths+0.2372*impact+0.0032**player.ADR+0.1587)
}
