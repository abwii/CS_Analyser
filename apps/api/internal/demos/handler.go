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

// DemoSide is one of the two teams of a demo, identified by the side it ended
// the match on.
type DemoSide struct {
	Players []string   `json:"players"`
	Teams   []DemoTeam `json:"teams"`
}

type DemoTeam struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Source string `json:"source"`
}

type Demo struct {
	ID          string    `json:"id"`
	MapName     string    `json:"mapName"`
	Winner      string    `json:"winner"`
	TeamTScore  int       `json:"teamTScore"`
	TeamCTScore int       `json:"teamCtScore"`
	PlayerCount int       `json:"playerCount"`
	CreatedAt   time.Time `json:"createdAt"`
	T           DemoSide  `json:"t"`
	CT          DemoSide  `json:"ct"`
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
			jsonb_array_length(players), created_at, players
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
		var players []demoPlayer
		if err := rows.Scan(&id, &demo.MapName, &demo.Winner, &demo.TeamTScore, &demo.TeamCTScore, &demo.PlayerCount, &demo.CreatedAt, &players); err != nil {
			return PaginatedDemos{}, err
		}
		demo.T = DemoSide{Players: playerNames(players, teamNumberT), Teams: []DemoTeam{}}
		demo.CT = DemoSide{Players: playerNames(players, teamNumberCT), Teams: []DemoTeam{}}
		demo.ID = strconv.FormatInt(id, 10)
		list = append(list, demo)
	}
	if err := rows.Err(); err != nil {
		return PaginatedDemos{}, err
	}

	if err := attachTeams(ctx, pool, list); err != nil {
		return PaginatedDemos{}, err
	}

	return PaginatedDemos{Demos: list, Total: total, Page: page, PageSize: pageSize}, nil
}

type demoPlayer struct {
	Name       string `json:"name"`
	TeamNumber int    `json:"team_number"`
}

func playerNames(players []demoPlayer, teamNumber int) []string {
	names := []string{}
	for _, player := range players {
		if player.TeamNumber == teamNumber {
			names = append(names, player.Name)
		}
	}
	return names
}

func attachTeams(ctx context.Context, pool *pgxpool.Pool, list []Demo) error {
	ids := make([]int64, len(list))
	byID := make(map[int64]*Demo, len(list))
	for i := range list {
		id, err := strconv.ParseInt(list[i].ID, 10, 64)
		if err != nil {
			return err
		}
		ids[i] = id
		byID[id] = &list[i]
	}

	rows, err := pool.Query(
		ctx,
		`SELECT a.demo_id, a.team_number, a.source, t.id::text, t.name
		FROM demo_team_affiliations a
		JOIN teams t ON t.id = a.team_id
		WHERE a.demo_id = ANY($1)
		ORDER BY t.name`,
		ids,
	)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var demoID int64
		var number int
		var team DemoTeam
		if err := rows.Scan(&demoID, &number, &team.Source, &team.ID, &team.Name); err != nil {
			return err
		}
		side := &byID[demoID].T
		if number == teamNumberCT {
			side = &byID[demoID].CT
		}
		side.Teams = append(side.Teams, team)
	}
	return rows.Err()
}
