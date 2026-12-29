package demos

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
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
	PlayedAt    time.Time `json:"playedAt"`
	MatchType   string    `json:"matchType"`
	T           DemoSide  `json:"t"`
	CT          DemoSide  `json:"ct"`
	// SharedWith holds the ids of the viewer's teams that can see the demo.
	SharedWith []string `json:"sharedWith"`
	// Seasons holds those of the viewer's teams the demo is filed in.
	Seasons   []DemoSeason `json:"seasons"`
	CanManage bool         `json:"canManage"`
	// FileDeletedAt is when the original file was removed. The demo cannot be
	// processed again without it.
	FileDeletedAt *time.Time `json:"fileDeletedAt"`
}

type DemoSeason struct {
	ID     string `json:"id"`
	TeamID string `json:"teamId"`
	Name   string `json:"name"`
}

type PaginatedDemos struct {
	Demos    []Demo `json:"demos"`
	Total    int    `json:"total"`
	Page     int    `json:"page"`
	PageSize int    `json:"pageSize"`
}

// NewListHandler lists the demos the viewer can see.
func NewListHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		page := pagination.ParsePositiveInt(r.URL.Query().Get("page"), 1)
		pageSize := pagination.Clamp(pagination.ParsePositiveInt(r.URL.Query().Get("pageSize"), defaultPageSize), maxPageSize)

		if raw := r.URL.Query().Get("demo"); raw != "" {
			demoID, err := strconv.ParseInt(raw, 10, 64)
			if err != nil {
				http.Error(w, "invalid demo id", http.StatusBadRequest)
				return
			}
			page, err = findDemoPage(r.Context(), pool, viewer, demoID, pageSize)
			if errors.Is(err, pgx.ErrNoRows) {
				http.Error(w, "demo not found", http.StatusNotFound)
				return
			}
			if err != nil {
				log.Printf("failed to find demo: %v", err)
				http.Error(w, "failed to load demos", http.StatusInternalServerError)
				return
			}
		}

		result, err := loadDemos(r.Context(), pool, viewer, page, pageSize)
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

func findDemoPage(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, demoID int64, pageSize int) (page int, err error) {
	err = pool.QueryRow(
		ctx,
		`SELECT (
			SELECT count(*) FROM demos before
			WHERE (before.played_at, before.id) > (d.played_at, d.id) AND has_demo_access(before.id, $3)
		) / $2 + 1
		FROM demos d
		WHERE d.id = $1 AND has_demo_access(d.id, $3)`,
		demoID, pageSize, viewer.DemoFilter(),
	).Scan(&page)
	return page, err
}

// loadDemos leaves out the demos of the example team, which are not the
// viewer's.
func loadDemos(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, page, pageSize int) (PaginatedDemos, error) {
	var total int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM demos WHERE has_demo_access(id, $1)", viewer.DemoFilter()).Scan(&total); err != nil {
		return PaginatedDemos{}, err
	}

	rows, err := pool.Query(
		ctx,
		`SELECT id, coalesce(map_name, ''), coalesce(winner, ''), team_t_score, team_ct_score,
			jsonb_array_length(players), played_at, match_type, players, file_deleted_at
		FROM demos
		WHERE has_demo_access(id, $3)
		ORDER BY played_at DESC, id DESC
		LIMIT $1 OFFSET $2`,
		pageSize,
		pagination.Offset(page, pageSize),
		viewer.DemoFilter(),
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
		if err := rows.Scan(&id, &demo.MapName, &demo.Winner, &demo.TeamTScore, &demo.TeamCTScore, &demo.PlayerCount, &demo.PlayedAt, &demo.MatchType, &players, &demo.FileDeletedAt); err != nil {
			return PaginatedDemos{}, err
		}
		demo.T = DemoSide{Players: playerNames(players, teamNumberT), Teams: []DemoTeam{}}
		demo.CT = DemoSide{Players: playerNames(players, teamNumberCT), Teams: []DemoTeam{}}
		demo.ID = strconv.FormatInt(id, 10)
		demo.SharedWith, demo.Seasons = []string{}, []DemoSeason{}
		demo.CanManage = viewer.Admin
		list = append(list, demo)
	}
	if err := rows.Err(); err != nil {
		return PaginatedDemos{}, err
	}

	if err := attachTeams(ctx, pool, viewer, list); err != nil {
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

func attachTeams(ctx context.Context, pool *pgxpool.Pool, viewer access.Viewer, list []Demo) error {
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
		WHERE a.demo_id = ANY($1) AND ($2 OR EXISTS (
			SELECT 1 FROM team_members own
			WHERE own.team_id = coalesce(t.owner_team_id, t.id) AND own.steamid = $3 AND own.role IS NOT NULL
		))
		ORDER BY t.name`,
		ids, viewer.Admin, viewer.SteamID,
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
	if err := rows.Err(); err != nil {
		return err
	}

	shares, err := pool.Query(
		ctx,
		`SELECT da.demo_id, da.team_id::text, coalesce(own.role IN ('captain', 'coach'), false)
		FROM demo_access da
		LEFT JOIN team_members own ON own.team_id = da.team_id AND own.steamid = $3
		WHERE da.demo_id = ANY($1) AND ($2 OR own.role IS NOT NULL)
		ORDER BY da.team_id`,
		ids, viewer.Admin, viewer.SteamID,
	)
	if err != nil {
		return err
	}
	defer shares.Close()
	for shares.Next() {
		var demoID int64
		var teamID string
		var manages bool
		if err := shares.Scan(&demoID, &teamID, &manages); err != nil {
			return err
		}
		demo := byID[demoID]
		demo.SharedWith = append(demo.SharedWith, teamID)
		demo.CanManage = demo.CanManage || manages
	}
	if err := shares.Err(); err != nil {
		return err
	}

	seasons, err := pool.Query(
		ctx,
		`SELECT ds.demo_id, s.id::text, s.team_id::text, trim(s.competition || ' ' || s.name)
		FROM demo_seasons ds
		JOIN seasons s ON s.id = ds.season_id
		LEFT JOIN team_members own ON own.team_id = s.team_id AND own.steamid = $3
		WHERE ds.demo_id = ANY($1) AND ($2 OR own.role IS NOT NULL)
		ORDER BY s.starts_on DESC, s.id`,
		ids, viewer.Admin, viewer.SteamID,
	)
	if err != nil {
		return err
	}
	var (
		demoID int64
		season DemoSeason
	)
	_, err = pgx.ForEachRow(seasons, []any{&demoID, &season.ID, &season.TeamID, &season.Name}, func() error {
		byID[demoID].Seasons = append(byID[demoID].Seasons, season)
		return nil
	})
	return err
}
