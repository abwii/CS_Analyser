package players

import (
	"context"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/cache"
	"github.com/wbach/cs-analyser/apps/api/internal/pagination"
)

const matchesCacheTTL = 60 * time.Second
const defaultMatchesPageSize = 10
const maxMatchesPageSize = 50

type MatchPerformance struct {
	DemoID      string    `json:"demoId"`
	MapName     string    `json:"mapName"`
	PlayedAt    time.Time `json:"playedAt"`
	Winner      string    `json:"winner,omitempty"`
	TeamTScore  int       `json:"teamTScore"`
	TeamCTScore int       `json:"teamCtScore"`
	Metrics     Metrics   `json:"metrics"`
}

type PaginatedMatches struct {
	Matches  []MatchPerformance `json:"matches"`
	Total    int                `json:"total"`
	Page     int                `json:"page"`
	PageSize int                `json:"pageSize"`
}

// NewMatchesHandler lists a player's performance per individual demo, most
// recent first. The career-average metrics on /profile smooth out recent
// form swings; this surfaces the per-match numbers behind that average.
func NewMatchesHandler(pool *pgxpool.Pool, redisClient *redis.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		steamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid player id", http.StatusBadRequest)
			return
		}

		page := pagination.ParsePositiveInt(r.URL.Query().Get("page"), 1)
		pageSize := pagination.Clamp(pagination.ParsePositiveInt(r.URL.Query().Get("pageSize"), defaultMatchesPageSize), maxMatchesPageSize)

		ctx := r.Context()
		filter := access.PlayerDemoFilter(ctx)
		key := matchesCacheKey(steamID, page, pageSize) + cacheScope(filter)

		if cached, hit, err := cache.GetJSON[PaginatedMatches](ctx, redisClient, key); err != nil {
			log.Printf("failed to read player matches cache: %v", err)
		} else if hit {
			writeJSON(w, cached)
			return
		}

		result, err := loadMatchPerformances(ctx, pool, steamID, filter, page, pageSize)
		if err != nil {
			log.Printf("failed to load player matches: %v", err)
			http.Error(w, "failed to load player matches", http.StatusInternalServerError)
			return
		}

		if err := cache.SetJSON(ctx, redisClient, key, result, matchesCacheTTL); err != nil {
			log.Printf("failed to write player matches cache: %v", err)
		}

		writeJSON(w, result)
	}
}

func matchesCacheKey(steamID int64, page, pageSize int) string {
	return "player-matches:" + strconv.FormatInt(steamID, 10) +
		":" + strconv.Itoa(page) + ":" + strconv.Itoa(pageSize)
}

func loadMatchPerformances(ctx context.Context, pool *pgxpool.Pool, steamID int64, filter *int64, page, pageSize int) (PaginatedMatches, error) {
	var total int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM player_stats WHERE steamid = $1 AND can_see_demo(demo_id, $2)", steamID, filter).Scan(&total); err != nil {
		return PaginatedMatches{}, err
	}

	rows, err := pool.Query(
		ctx,
		`SELECT ps.demo_id, d.map_name, d.played_at, d.winner, d.team_t_score, d.team_ct_score,
		        ps.kpr, ps.dpr, ps.kast, ps.impact, ps.adr
		 FROM player_stats ps
		 JOIN demos d ON d.id = ps.demo_id
		 WHERE ps.steamid = $1 AND can_see_demo(d.id, $4)
		 ORDER BY d.played_at DESC, d.id DESC
		 LIMIT $2 OFFSET $3`,
		steamID,
		pageSize,
		pagination.Offset(page, pageSize),
		filter,
	)
	if err != nil {
		return PaginatedMatches{}, err
	}
	defer rows.Close()

	matches := []MatchPerformance{}
	for rows.Next() {
		var demoID int64
		var mapName, winner *string
		var match MatchPerformance

		if err := rows.Scan(
			&demoID, &mapName, &match.PlayedAt, &winner, &match.TeamTScore, &match.TeamCTScore,
			&match.Metrics.KPR, &match.Metrics.DPR, &match.Metrics.KAST, &match.Metrics.Impact, &match.Metrics.ADR,
		); err != nil {
			return PaginatedMatches{}, err
		}

		match.DemoID = strconv.FormatInt(demoID, 10)
		if mapName != nil {
			match.MapName = *mapName
		}
		if winner != nil {
			match.Winner = *winner
		}
		matches = append(matches, match)
	}
	if err := rows.Err(); err != nil {
		return PaginatedMatches{}, err
	}

	return PaginatedMatches{Matches: matches, Total: total, Page: page, PageSize: pageSize}, nil
}
