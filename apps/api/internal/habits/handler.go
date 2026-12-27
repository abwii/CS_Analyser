package habits

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/wbach/cs-analyser/apps/api/internal/cache"
)

// Habits describe how someone plays now, so only recent matches count.
const maxMatches = 20

const cacheTTL = 60 * time.Second

// Positions are sampled every 2s from the start of the round, freeze time
// included. The 18th sample is about 35s in, once CT players have settled.
const setupSampleIndex = 18

// setupAreaSize is the side, in game units, of the grid cells used to decide
// that two positions are "the same place". A bombsite spans a few cells.
const setupAreaSize = 500

type Match struct {
	DemoID    string    `json:"demoId"`
	MapName   string    `json:"mapName"`
	CreatedAt time.Time `json:"createdAt"`
	Verdicts  []Verdict `json:"verdicts"`
}

type Habits struct {
	// Report is the wording of the verdicts below, one entry per paragraph.
	Report  []string  `json:"report"`
	Overall []Verdict `json:"overall"`
	Matches []Match   `json:"matches"`
}

func NewHandler(pool *pgxpool.Pool, redisClient *redis.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		steamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid player id", http.StatusBadRequest)
			return
		}

		ctx := r.Context()
		key := "player-habits:" + strconv.FormatInt(steamID, 10)
		result, hit, err := cache.GetJSON[Habits](ctx, redisClient, key)
		if err != nil {
			log.Printf("failed to read player habits cache: %v", err)
		}
		if !hit {
			result, err = loadHabits(ctx, pool, steamID)
			if err != nil {
				log.Printf("failed to load player habits: %v", err)
				http.Error(w, "failed to load player habits", http.StatusInternalServerError)
				return
			}
			if err := cache.SetJSON(ctx, redisClient, key, result, cacheTTL); err != nil {
				log.Printf("failed to write player habits cache: %v", err)
			}
		}

		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(result); err != nil {
			log.Printf("failed to write player habits response: %v", err)
		}
	}
}

func loadHabits(ctx context.Context, pool *pgxpool.Pool, steamID int64) (Habits, error) {
	rows, err := pool.Query(
		ctx,
		`WITH recent AS (
			SELECT ps.*, d.map_name, d.created_at AS played_at, d.team_t_score + d.team_ct_score AS score_rounds
			FROM player_stats ps
			JOIN demos d ON d.id = ps.demo_id
			WHERE ps.steamid = $1
			ORDER BY d.created_at DESC, d.id DESC
			LIMIT $2
		), samples AS (
			SELECT demo_id, x, y, row_number() OVER (PARTITION BY demo_id, round ORDER BY tick) AS sample_index
			FROM player_positions
			WHERE steamid = $1 AND team = 'defense' AND demo_id IN (SELECT demo_id FROM recent)
		), areas AS (
			SELECT demo_id, count(*) AS setups
			FROM samples
			WHERE sample_index = $3
			GROUP BY demo_id, floor(x / $4::float8), floor(y / $4::float8)
		), setups AS (
			SELECT demo_id, sum(setups)::int AS total, max(setups)::int AS repeated
			FROM areas
			GROUP BY demo_id
		)
		SELECT r.demo_id::text, coalesce(r.map_name, ''), r.played_at,
			coalesce(r.rounds, r.score_rounds)::float8, r.kast, r.dpr, r.adr,
			coalesce(r.deaths, 0), coalesce(r.traded_deaths, 0),
			coalesce(r.opening_kills, 0), coalesce(r.opening_deaths, 0),
			coalesce(s.total, 0), coalesce(s.repeated, 0)
		FROM recent r
		LEFT JOIN setups s ON s.demo_id = r.demo_id
		ORDER BY r.played_at DESC, r.demo_id DESC`,
		steamID, maxMatches, setupSampleIndex, setupAreaSize,
	)
	if err != nil {
		return Habits{}, err
	}
	defer rows.Close()

	var total Sample
	matches := []Match{}
	for rows.Next() {
		sample := Sample{Matches: 1}
		var match Match
		if err := rows.Scan(
			&match.DemoID, &match.MapName, &match.CreatedAt,
			&sample.Rounds, &sample.KAST, &sample.DPR, &sample.ADR,
			&sample.Deaths, &sample.TradedDeaths, &sample.OpeningKills, &sample.OpeningDeaths,
			&sample.SetupRounds, &sample.RepeatedSetups,
		); err != nil {
			return Habits{}, err
		}
		match.Verdicts = Evaluate(sample)
		matches = append(matches, match)
		total = total.add(sample)
	}
	if err := rows.Err(); err != nil {
		return Habits{}, err
	}

	overall := Evaluate(total)
	return Habits{Report: Report(overall, matches), Overall: overall, Matches: matches}, nil
}
