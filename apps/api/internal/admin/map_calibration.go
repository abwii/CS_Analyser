package admin

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type calibrationInput struct {
	MinX float64 `json:"minX"`
	MaxX float64 `json:"maxX"`
	MinY float64 `json:"minY"`
	MaxY float64 `json:"maxY"`
}

func (c calibrationInput) validate() error {
	if c.MinX >= c.MaxX {
		return errors.New("minX must be less than maxX")
	}
	if c.MinY >= c.MaxY {
		return errors.New("minY must be less than maxY")
	}
	return nil
}

// NewUpdateMapCalibrationHandler sets the manual world-to-pixel calibration
// bounds for a map's radar image, so player positions project onto the
// actual image pixels instead of an auto-fit bounding box of observed data.
func NewUpdateMapCalibrationHandler(pool *pgxpool.Pool, publicBaseURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid map id", http.StatusBadRequest)
			return
		}

		var input calibrationInput
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if err := input.validate(); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		row, err := scanMapRow(pool.QueryRow(
			r.Context(),
			`UPDATE competitive_maps
			 SET bounds_min_x = $1, bounds_max_x = $2, bounds_min_y = $3, bounds_max_y = $4
			 WHERE id = $5
			 RETURNING `+mapColumns,
			input.MinX,
			input.MaxX,
			input.MinY,
			input.MaxY,
			id,
		).Scan)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				http.Error(w, "map not found", http.StatusNotFound)
				return
			}
			log.Printf("failed to update map calibration: %v", err)
			http.Error(w, "failed to update calibration", http.StatusInternalServerError)
			return
		}

		writeJSON(w, row.toCompetitiveMap(publicBaseURL))
	}
}
