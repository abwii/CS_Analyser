package admin

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/radar"
)

// WorldBounds is the manual world-to-pixel calibration for a map's radar
// image: the world (X, Y) coordinates that correspond to the image's edges.
// Mirrors the shape players.WorldBounds exposes on player profiles.
type WorldBounds struct {
	MinX float64 `json:"minX"`
	MaxX float64 `json:"maxX"`
	MinY float64 `json:"minY"`
	MaxY float64 `json:"maxY"`
}

type CompetitiveMap struct {
	ID       string       `json:"id"`
	Name     string       `json:"name"`
	Active   bool         `json:"active"`
	ImageURL string       `json:"imageUrl,omitempty"`
	Bounds   *WorldBounds `json:"bounds,omitempty"`
	// HasLowerLevel asks for a second image, of the level below.
	HasLowerLevel bool   `json:"hasLowerLevel"`
	LowerImageURL string `json:"lowerImageUrl,omitempty"`
	// ImageFromGame tells that nobody uploaded an image, and that the one shown
	// is imported from the game.
	ImageFromGame bool `json:"imageFromGame"`
}

type mapInput struct {
	Name   string `json:"name"`
	Active bool   `json:"active"`
}

const mapColumns = `id, name, active, image_key, lower_image_key, bounds_min_x, bounds_max_x, bounds_min_y, bounds_max_y,
	(SELECT version FROM game_map_images WHERE map_name = competitive_maps.name AND kind = 'radar'),
	(SELECT version FROM game_map_images WHERE map_name = competitive_maps.name AND kind = 'lower')`

// mapRow mirrors mapColumns; image/bounds fields are nullable since a map
// may not have a radar image or calibration yet.
type mapRow struct {
	ID       int64
	Name     string
	Active   bool
	ImageKey *string
	LowerKey *string
	MinX     *float64
	MaxX     *float64
	MinY     *float64
	MaxY     *float64
	// Versions of the images imported from the game.
	GameVersion      *string
	GameLowerVersion *string
}

func (row mapRow) toCompetitiveMap(publicBaseURL string) CompetitiveMap {
	m := CompetitiveMap{
		ID:            strconv.FormatInt(row.ID, 10),
		Name:          row.Name,
		Active:        row.Active,
		HasLowerLevel: radar.HasLowerLevel(row.Name) || row.GameLowerVersion != nil,
	}
	if row.ImageKey != nil && *row.ImageKey != "" {
		m.ImageURL = radar.ImageURL(publicBaseURL, row.ID, false)
	} else if row.GameVersion != nil {
		m.ImageURL = radar.GameImageURL(publicBaseURL, row.Name, "radar", *row.GameVersion)
		m.ImageFromGame = true
	}
	if row.LowerKey != nil && *row.LowerKey != "" {
		m.LowerImageURL = radar.ImageURL(publicBaseURL, row.ID, true)
	} else if row.GameLowerVersion != nil {
		m.LowerImageURL = radar.GameImageURL(publicBaseURL, row.Name, "lower", *row.GameLowerVersion)
	}
	if row.MinX != nil && row.MaxX != nil && row.MinY != nil && row.MaxY != nil {
		m.Bounds = &WorldBounds{MinX: *row.MinX, MaxX: *row.MaxX, MinY: *row.MinY, MaxY: *row.MaxY}
	}
	return m
}

func scanMapRow(scan func(dest ...interface{}) error) (mapRow, error) {
	var row mapRow
	err := scan(&row.ID, &row.Name, &row.Active, &row.ImageKey, &row.LowerKey, &row.MinX, &row.MaxX, &row.MinY, &row.MaxY, &row.GameVersion, &row.GameLowerVersion)
	return row, err
}

func NewListMapsHandler(pool *pgxpool.Pool, publicBaseURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rows, err := pool.Query(r.Context(), "SELECT "+mapColumns+" FROM competitive_maps ORDER BY name ASC")
		if err != nil {
			log.Printf("failed to query maps: %v", err)
			http.Error(w, "failed to load maps", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		maps := []CompetitiveMap{}
		for rows.Next() {
			row, err := scanMapRow(rows.Scan)
			if err != nil {
				log.Printf("failed to scan map: %v", err)
				http.Error(w, "failed to load maps", http.StatusInternalServerError)
				return
			}
			maps = append(maps, row.toCompetitiveMap(publicBaseURL))
		}
		if err := rows.Err(); err != nil {
			log.Printf("failed to iterate maps: %v", err)
			http.Error(w, "failed to load maps", http.StatusInternalServerError)
			return
		}

		writeJSON(w, maps)
	}
}

// ActiveMapNames returns a loader for the names of the active map pool.
func ActiveMapNames(pool *pgxpool.Pool) func(context.Context) ([]string, error) {
	return func(ctx context.Context) ([]string, error) {
		rows, err := pool.Query(ctx, "SELECT name FROM competitive_maps WHERE active ORDER BY name ASC")
		if err != nil {
			return nil, err
		}
		return pgx.CollectRows(rows, pgx.RowTo[string])
	}
}

// NewCreateMapHandler adds a map to the pool. onChange is called once done.
func NewCreateMapHandler(pool *pgxpool.Pool, publicBaseURL string, onChange func()) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input mapInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if input.Name == "" {
			http.Error(w, "name is required", http.StatusBadRequest)
			return
		}

		row, err := scanMapRow(pool.QueryRow(
			r.Context(),
			"INSERT INTO competitive_maps (name, active) VALUES ($1, $2) RETURNING "+mapColumns,
			input.Name,
			input.Active,
		).Scan)
		if err != nil {
			log.Printf("failed to create map: %v", err)
			http.Error(w, "failed to create map", http.StatusInternalServerError)
			return
		}

		onChange()
		w.WriteHeader(http.StatusCreated)
		writeJSON(w, row.toCompetitiveMap(publicBaseURL))
	}
}

// NewUpdateMapHandler changes a map of the pool. onChange is called once done.
func NewUpdateMapHandler(pool *pgxpool.Pool, publicBaseURL string, onChange func()) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid map id", http.StatusBadRequest)
			return
		}

		var input mapInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if input.Name == "" {
			http.Error(w, "name is required", http.StatusBadRequest)
			return
		}

		row, err := scanMapRow(pool.QueryRow(
			r.Context(),
			"UPDATE competitive_maps SET name = $1, active = $2 WHERE id = $3 RETURNING "+mapColumns,
			input.Name,
			input.Active,
			id,
		).Scan)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				http.Error(w, "map not found", http.StatusNotFound)
				return
			}
			log.Printf("failed to update map: %v", err)
			http.Error(w, "failed to update map", http.StatusInternalServerError)
			return
		}

		onChange()
		writeJSON(w, row.toCompetitiveMap(publicBaseURL))
	}
}

func NewDeleteMapHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid map id", http.StatusBadRequest)
			return
		}

		tag, err := pool.Exec(r.Context(), "DELETE FROM competitive_maps WHERE id = $1", id)
		if err != nil {
			log.Printf("failed to delete map: %v", err)
			http.Error(w, "failed to delete map", http.StatusInternalServerError)
			return
		}
		if tag.RowsAffected() == 0 {
			http.Error(w, "map not found", http.StatusNotFound)
			return
		}

		w.WriteHeader(http.StatusNoContent)
	}
}
