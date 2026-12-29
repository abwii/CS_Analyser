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

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/cache"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

// Habits describe how someone plays now, so only recent matches count.
const maxMatches = 20

const cacheTTL = 60 * time.Second

// setupSeconds is when CT players have settled, counted from the end of the
// freeze time. Positions are sampled every 2s, so each round has one sample in
// the 2s that follow, if the player is still alive.
const setupSeconds = 20

type Match struct {
	DemoID   string    `json:"demoId"`
	MapName  string    `json:"mapName"`
	PlayedAt time.Time `json:"playedAt"`
	// MatchType tells an official from a practice match.
	MatchType string    `json:"matchType"`
	Verdicts  []Verdict `json:"verdicts"`
	Values    []Value   `json:"values"`
}

type Habits struct {
	// Report is the wording of the verdicts below, one entry per paragraph.
	Report  []string  `json:"report"`
	Overall []Verdict `json:"overall"`
	Matches []Match   `json:"matches"`
	// Rounds are those of the matches above that verdicts refer to.
	Rounds []dossier.Round `json:"rounds"`
}

func NewHandler(pool *pgxpool.Pool, redisClient *redis.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		steamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid player id", http.StatusBadRequest)
			return
		}

		ctx := r.Context()
		filter := access.PlayerDemoFilter(ctx)
		key := "player-habits:" + strconv.FormatInt(steamID, 10)
		if filter != nil {
			key += ":seen-by:" + strconv.FormatInt(*filter, 10)
		}
		result, hit, err := cache.GetJSON[Habits](ctx, redisClient, key)
		if err != nil {
			log.Printf("failed to read player habits cache: %v", err)
		}
		if !hit {
			result, err = Load(ctx, pool, steamID, filter, nil)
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

// Load reads the habits of a player over their latest matches, among the demos
// the viewer can see. A season keeps its matches only.
func Load(ctx context.Context, pool *pgxpool.Pool, steamID int64, filter, seasonID *int64) (Habits, error) {
	// Before the query below: asking for a connection while holding another one
	// blocks everything once all of them are in the same case.
	data, err := matchdata.LoadPlayer(ctx, pool, matchdata.PlayerFilter{SteamID: steamID, Matches: maxMatches, Viewer: filter, SeasonID: seasonID})
	if err != nil {
		return Habits{}, err
	}
	rows, err := pool.Query(
		ctx,
		`WITH recent AS (
			SELECT ps.*, d.map_name, d.played_at, d.match_type, d.team_t_score + d.team_ct_score AS score_rounds
			FROM player_stats ps
			JOIN demos d ON d.id = ps.demo_id
			WHERE ps.steamid = $1 AND can_see_demo(d.id, $4)
				AND ($5::bigint IS NULL OR d.id IN (SELECT demo_id FROM demo_seasons WHERE season_id = $5))
			ORDER BY d.played_at DESC, d.id DESC
			LIMIT $2
		), areas AS (
			SELECT demo_id, count(*) AS setups
			FROM player_positions
			WHERE steamid = $1 AND team = 'defense' AND demo_id IN (SELECT demo_id FROM recent)
				AND callout IS NOT NULL AND round_seconds >= $3::float8 AND round_seconds < $3::float8 + 2
			GROUP BY demo_id, callout
		), setups AS (
			SELECT demo_id, sum(setups)::int AS total, max(setups)::int AS repeated
			FROM areas
			GROUP BY demo_id
		)
		SELECT r.demo_id::text, coalesce(r.map_name, ''), r.played_at, r.match_type,
			coalesce(r.rounds, r.score_rounds)::float8, r.kast, r.dpr, r.adr,
			coalesce(r.deaths, 0), coalesce(r.traded_deaths, 0),
			coalesce(r.opening_kills, 0), coalesce(r.opening_deaths, 0),
			coalesce(s.total, 0), coalesce(s.repeated, 0)
		FROM recent r
		LEFT JOIN setups s ON s.demo_id = r.demo_id
		ORDER BY r.played_at DESC, r.demo_id DESC`,
		steamID, maxMatches, setupSeconds, filter, seasonID,
	)
	if err != nil {
		return Habits{}, err
	}
	defer rows.Close()
	positions := map[string][]int{}
	for i, round := range data.Rounds {
		demoID := strconv.FormatInt(round.DemoID, 10)
		positions[demoID] = append(positions[demoID], i)
	}

	var total Sample
	matches := []Match{}
	for rows.Next() {
		sample := Sample{Matches: 1}
		var match Match
		if err := rows.Scan(
			&match.DemoID, &match.MapName, &match.PlayedAt, &match.MatchType,
			&sample.Rounds, &sample.KAST, &sample.DPR, &sample.ADR,
			&sample.Deaths, &sample.TradedDeaths, &sample.OpeningKills, &sample.OpeningDeaths,
			&sample.SetupRounds, &sample.RepeatedSetups,
		); err != nil {
			return Habits{}, err
		}
		played := make([]*matchdata.Round, 0, len(positions[match.DemoID]))
		for _, i := range positions[match.DemoID] {
			played = append(played, data.Rounds[i])
		}
		sample.observe(played, positions[match.DemoID], steamID)
		match.Verdicts, match.Values = Evaluate(sample), Values(sample)
		matches = append(matches, match)
		total = total.add(sample)
	}
	if err := rows.Err(); err != nil {
		return Habits{}, err
	}

	overall := Evaluate(total)
	return Habits{Report: Report(overall, matches), Overall: overall, Matches: matches, Rounds: dossier.References(data)}, nil
}
