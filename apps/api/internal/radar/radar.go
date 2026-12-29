// Package radar places world coordinates on the radar image of a map.
package radar

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Size in pixels of the radar images of the game.
const imageSize = 1024

type Bounds struct {
	MinX float64 `json:"minX"`
	MaxX float64 `json:"maxX"`
	MinY float64 `json:"minY"`
	MaxY float64 `json:"maxY"`
}

type Map struct {
	Name     string `json:"name"`
	ImageURL string `json:"imageUrl"`
	// Bounds are nil for an unknown map that nobody calibrated.
	Bounds *Bounds `json:"bounds"`
	// Lower is set on a map with a level under another.
	Lower *LowerLevel `json:"lower"`
}

// LowerLevel is what lies under an altitude.
type LowerLevel struct {
	BelowZ   float64 `json:"belowZ"`
	ImageURL string  `json:"imageUrl"`
}

// overview is how the game itself places a map on its radar image: the world
// coordinates of the upper left corner, and world units per pixel.
type overview struct {
	x, y, scale float64
	lowerBelow  *float64
}

func altitude(z float64) *float64 { return &z }

// overviews come from resource/overviews in the game files. They are used until
// the ones of the current version of the game are imported.
var overviews = map[string]overview{
	"de_ancient":  {x: -2953, y: 2164, scale: 5},
	"de_anubis":   {x: -2796, y: 3328, scale: 5.22},
	"de_cache":    {x: -2000, y: 3250, scale: 5.5},
	"de_dust2":    {x: -2476, y: 3239, scale: 4.4},
	"de_inferno":  {x: -2087, y: 3870, scale: 4.9},
	"de_mirage":   {x: -3230, y: 1713, scale: 5},
	"de_nuke":     {x: -3453, y: 2887, scale: 7, lowerBelow: altitude(-495)},
	"de_overpass": {x: -4831, y: 1781, scale: 5.2},
	"de_train":    {x: -2308, y: 2078, scale: 4.082077, lowerBelow: altitude(-50)},
	"de_vertigo":  {x: -3168, y: 1762, scale: 4, lowerBelow: altitude(11700)},
}

// HasLowerLevel tells whether a map needs a second radar image.
func HasLowerLevel(mapName string) bool {
	return overviews[mapName].lowerBelow != nil
}

// KnownMaps are the maps that competitions play.
func KnownMaps() []string {
	return slices.Sorted(maps.Keys(overviews))
}

func (o overview) bounds() *Bounds {
	side := imageSize * o.scale
	return &Bounds{MinX: o.x, MaxX: o.x + side, MinY: o.y - side, MaxY: o.y}
}

// Load returns what is known of a map. What an admin uploaded or calibrated
// comes before what the game says.
func Load(ctx context.Context, pool *pgxpool.Pool, mapName, publicBaseURL string) (Map, error) {
	loaded := Map{Name: mapName}
	if known, ok := overviews[mapName]; ok {
		loaded.place(known)
	}
	if err := loadGameMap(ctx, pool, &loaded, publicBaseURL); err != nil {
		return Map{}, err
	}

	var id int64
	var hasImage, hasLowerImage bool
	var minX, maxX, minY, maxY *float64
	err := pool.QueryRow(
		ctx,
		`SELECT id, coalesce(image_key, '') <> '', coalesce(lower_image_key, '') <> '',
			bounds_min_x, bounds_max_x, bounds_min_y, bounds_max_y
		FROM competitive_maps WHERE name = $1`,
		mapName,
	).Scan(&id, &hasImage, &hasLowerImage, &minX, &maxX, &minY, &maxY)
	if errors.Is(err, pgx.ErrNoRows) {
		return loaded, nil
	}
	if err != nil {
		return Map{}, err
	}

	if hasImage {
		loaded.ImageURL = ImageURL(publicBaseURL, id, false)
	}
	if loaded.Lower != nil && hasLowerImage {
		loaded.Lower.ImageURL = ImageURL(publicBaseURL, id, true)
	}
	if minX != nil && maxX != nil && minY != nil && maxY != nil {
		loaded.Bounds = &Bounds{MinX: *minX, MaxX: *maxX, MinY: *minY, MaxY: *maxY}
	}
	return loaded, nil
}

func (m *Map) place(known overview) {
	m.Bounds = known.bounds()
	m.Lower = nil
	if known.lowerBelow != nil {
		m.Lower = &LowerLevel{BelowZ: *known.lowerBelow}
	}
}

// loadGameMap adds what was imported from the current version of the game.
func loadGameMap(ctx context.Context, pool *pgxpool.Pool, loaded *Map, publicBaseURL string) error {
	var x, y, scale, lowerBelow *float64
	var version, lowerVersion *string
	err := pool.QueryRow(
		ctx,
		`SELECT g.pos_x, g.pos_y, g.scale, g.lower_below, upper.version, lower.version
		FROM game_maps g
		LEFT JOIN game_map_images upper ON upper.map_name = g.name AND upper.kind = 'radar'
		LEFT JOIN game_map_images lower ON lower.map_name = g.name AND lower.kind = 'lower'
		WHERE g.name = $1`,
		loaded.Name,
	).Scan(&x, &y, &scale, &lowerBelow, &version, &lowerVersion)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if x != nil && y != nil && scale != nil {
		loaded.place(overview{x: *x, y: *y, scale: *scale, lowerBelow: lowerBelow})
	}
	if version != nil {
		loaded.ImageURL = GameImageURL(publicBaseURL, loaded.Name, "radar", *version)
	}
	if loaded.Lower != nil && lowerVersion != nil {
		loaded.Lower.ImageURL = GameImageURL(publicBaseURL, loaded.Name, "lower", *lowerVersion)
	}
	return nil
}

// GameImageURL is where an image imported from the game is served. The version
// makes browsers ask again when the image changes.
func GameImageURL(publicBaseURL, mapName, kind, version string) string {
	return fmt.Sprintf("%s/maps/%s/images/%s?v=%s", publicBaseURL, mapName, kind, version)
}

// ImageURL is where the radar image an admin uploaded is served.
func ImageURL(publicBaseURL string, mapID int64, lower bool) string {
	url := fmt.Sprintf("%s/maps/%d/image", publicBaseURL, mapID)
	if lower {
		url += "?level=lower"
	}
	return url
}
