package players

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"slices"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const maxPositions = 2000
const minBoundsPadding = 50.0
const boundsPaddingRatio = 0.05

type WorldBounds struct {
	MinX float64 `json:"minX"`
	MaxX float64 `json:"maxX"`
	MinY float64 `json:"minY"`
	MaxY float64 `json:"maxY"`
}

type Map struct {
	Name     string      `json:"name"`
	ImageURL string      `json:"imageUrl"`
	Bounds   WorldBounds `json:"bounds"`
}

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	Z float64 `json:"z"`
}

// Positions are a player's latest samples on one map.
type Positions struct {
	// Maps lists the maps the player has samples on, last played first.
	Maps   []string `json:"maps"`
	Map    Map      `json:"map"`
	Points []Point  `json:"points"`
}

// sides maps the side query parameter to player_positions.team. An empty
// team keeps both sides.
var sides = map[string]string{"": "", "t": "attack", "ct": "defense"}

// positionFilter narrows samples down. Zero values keep everything.
type positionFilter struct {
	mapName string
	team    string
	// from and to bound the seconds since the end of the freeze time.
	from, to *float64
	// viewer is the second argument of can_see_demo.
	viewer *int64
}

func parsePositionFilter(query url.Values) (positionFilter, error) {
	filter := positionFilter{mapName: query.Get("map")}
	team, ok := sides[query.Get("side")]
	if !ok {
		return filter, errors.New("side must be t or ct")
	}
	filter.team = team
	for name, bound := range map[string]**float64{"from": &filter.from, "to": &filter.to} {
		raw := query.Get(name)
		if raw == "" {
			continue
		}
		seconds, err := strconv.ParseUint(raw, 10, 16)
		if err != nil {
			return filter, fmt.Errorf("%s must be a number of seconds", name)
		}
		value := float64(seconds)
		*bound = &value
	}
	return filter, nil
}

// NewPositionsHandler serves where a player stands on one map, optionally on
// one side or during one part of the round. The map defaults to the last one played: coordinates of different
// maps must never be mixed, they do not share the same origin.
func NewPositionsHandler(pool *pgxpool.Pool, publicBaseURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		steamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid player id", http.StatusBadRequest)
			return
		}
		filter, err := parsePositionFilter(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		filter.viewer = access.PlayerDemoFilter(r.Context())
		positions, err := loadPlayerPositions(r.Context(), pool, steamID, filter, publicBaseURL)
		if err != nil {
			log.Printf("failed to load player positions: %v", err)
			http.Error(w, "failed to load player positions", http.StatusInternalServerError)
			return
		}
		writeJSON(w, positions)
	}
}

func loadPlayerPositions(ctx context.Context, pool *pgxpool.Pool, steamID int64, filter positionFilter, publicBaseURL string) (Positions, error) {
	maps, err := loadPlayedMaps(ctx, pool, steamID, filter.viewer)
	if err != nil {
		return Positions{}, err
	}
	if filter.mapName == "" && len(maps) > 0 {
		filter.mapName = maps[0]
	}
	mapName := filter.mapName
	if !slices.Contains(maps, mapName) {
		return Positions{Maps: maps, Map: Map{Name: mapName}, Points: []Point{}}, nil
	}

	points, err := loadPoints(ctx, pool, steamID, filter)
	if err != nil {
		return Positions{}, err
	}
	calibration, err := loadMapCalibration(ctx, pool, mapName)
	if err != nil {
		return Positions{}, err
	}

	mapInfo := Map{Name: mapName, Bounds: computeBounds(points)}
	if calibration != nil {
		if calibration.ImageKey != nil && *calibration.ImageKey != "" {
			mapInfo.ImageURL = fmt.Sprintf("%s/maps/%d/image", publicBaseURL, calibration.ID)
		}
		if calibration.MinX != nil && calibration.MaxX != nil && calibration.MinY != nil && calibration.MaxY != nil {
			mapInfo.Bounds = WorldBounds{
				MinX: *calibration.MinX,
				MaxX: *calibration.MaxX,
				MinY: *calibration.MinY,
				MaxY: *calibration.MaxY,
			}
		}
	}
	return Positions{Maps: maps, Map: mapInfo, Points: points}, nil
}

func loadPlayedMaps(ctx context.Context, pool *pgxpool.Pool, steamID int64, viewer *int64) ([]string, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT d.map_name
		FROM demos d
		JOIN player_stats ps ON ps.demo_id = d.id
		WHERE ps.steamid = $1 AND d.map_name IS NOT NULL AND can_see_demo(d.id, $2)
			AND EXISTS (SELECT 1 FROM player_positions pp WHERE pp.demo_id = d.id AND pp.steamid = $1)
		GROUP BY d.map_name
		ORDER BY max(d.played_at) DESC, d.map_name`,
		steamID, viewer,
	)
	if err != nil {
		return nil, err
	}
	maps, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if maps == nil {
		maps = []string{}
	}
	return maps, err
}

func loadPoints(ctx context.Context, pool *pgxpool.Pool, steamID int64, filter positionFilter) ([]Point, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT pp.x, pp.y, pp.z
		FROM player_positions pp
		JOIN demos d ON d.id = pp.demo_id
		WHERE pp.steamid = $1 AND d.map_name = $2 AND ($3 = '' OR pp.team = $3)
			AND ($4::float8 IS NULL OR pp.round_seconds >= $4) AND ($5::float8 IS NULL OR pp.round_seconds < $5) AND can_see_demo(d.id, $7)
		ORDER BY pp.id DESC
		LIMIT $6`,
		steamID, filter.mapName, filter.team, filter.from, filter.to, maxPositions, filter.viewer,
	)
	if err != nil {
		return nil, err
	}
	points, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Point])
	if points == nil {
		points = []Point{}
	}
	return points, err
}

// mapCalibration is the radar image + manual world-to-pixel bounds an admin
// configured for a competitive map (see admin.NewUploadMapImageHandler and
// admin.NewUpdateMapCalibrationHandler). Nil fields mean "not set yet".
type mapCalibration struct {
	ID                     int64
	ImageKey               *string
	MinX, MaxX, MinY, MaxY *float64
}

func loadMapCalibration(ctx context.Context, pool *pgxpool.Pool, mapName string) (*mapCalibration, error) {
	if mapName == "" {
		return nil, nil
	}

	var c mapCalibration
	err := pool.QueryRow(
		ctx,
		"SELECT id, image_key, bounds_min_x, bounds_max_x, bounds_min_y, bounds_max_y FROM competitive_maps WHERE name = $1",
		mapName,
	).Scan(&c.ID, &c.ImageKey, &c.MinX, &c.MaxX, &c.MinY, &c.MaxY)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &c, nil
}

func computeBounds(positions []Point) WorldBounds {
	if len(positions) == 0 {
		return WorldBounds{}
	}

	minX, maxX := positions[0].X, positions[0].X
	minY, maxY := positions[0].Y, positions[0].Y

	for _, point := range positions[1:] {
		if point.X < minX {
			minX = point.X
		}
		if point.X > maxX {
			maxX = point.X
		}
		if point.Y < minY {
			minY = point.Y
		}
		if point.Y > maxY {
			maxY = point.Y
		}
	}

	padX := boundsPaddingRatio * (maxX - minX)
	if padX < minBoundsPadding {
		padX = minBoundsPadding
	}
	padY := boundsPaddingRatio * (maxY - minY)
	if padY < minBoundsPadding {
		padY = minBoundsPadding
	}

	return WorldBounds{
		MinX: minX - padX,
		MaxX: maxX + padX,
		MinY: minY - padY,
		MaxY: maxY + padY,
	}
}
