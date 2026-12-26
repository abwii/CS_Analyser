package demos

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/pagination"
)

const defaultPageSize = 20
const maxPageSize = 100

type Demo struct {
	ID          string    `json:"id"`
	MapName     string    `json:"mapName"`
	Winner      string    `json:"winner"`
	TeamTScore  int       `json:"teamTScore"`
	TeamCTScore int       `json:"teamCtScore"`
	PlayerCount int       `json:"playerCount"`
	CreatedAt   time.Time `json:"createdAt"`
}

type PaginatedDemos struct {
	Demos    []Demo `json:"demos"`
	Total    int    `json:"total"`
	Page     int    `json:"page"`
	PageSize int    `json:"pageSize"`
}

func NewListHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page := pagination.ParsePositiveInt(r.URL.Query().Get("page"), 1)
		pageSize := pagination.Clamp(pagination.ParsePositiveInt(r.URL.Query().Get("pageSize"), defaultPageSize), maxPageSize)

		result, err := loadDemos(r.Context(), pool, page, pageSize)
		if err != nil {
			log.Printf("failed to load demos: %v", err)
			http.Error(w, "failed to load demos", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(result); err != nil {
			log.Printf("failed to write demos response: %v", err)
		}
	}
}

func loadDemos(ctx context.Context, pool *pgxpool.Pool, page, pageSize int) (PaginatedDemos, error) {
	var total int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM demos").Scan(&total); err != nil {
		return PaginatedDemos{}, err
	}

	rows, err := pool.Query(
		ctx,
		`SELECT id, coalesce(map_name, ''), coalesce(winner, ''), team_t_score, team_ct_score,
			jsonb_array_length(players), created_at
		FROM demos
		ORDER BY created_at DESC
		LIMIT $1 OFFSET $2`,
		pageSize,
		pagination.Offset(page, pageSize),
	)
	if err != nil {
		return PaginatedDemos{}, err
	}
	defer rows.Close()

	list := []Demo{}
	for rows.Next() {
		var id int64
		var demo Demo
		if err := rows.Scan(&id, &demo.MapName, &demo.Winner, &demo.TeamTScore, &demo.TeamCTScore, &demo.PlayerCount, &demo.CreatedAt); err != nil {
			return PaginatedDemos{}, err
		}
		demo.ID = strconv.FormatInt(id, 10)
		list = append(list, demo)
	}
	if err := rows.Err(); err != nil {
		return PaginatedDemos{}, err
	}

	return PaginatedDemos{Demos: list, Total: total, Page: page, PageSize: pageSize}, nil
}
