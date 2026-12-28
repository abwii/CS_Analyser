package demos

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Spot is where and when a grenade was thrown, or landed. Seconds count from
// the end of the freeze time.
type Spot struct {
	Seconds float64 `json:"seconds"`
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
	Z       float64 `json:"z"`
	Callout *string `json:"callout"`
}

type Blind struct {
	PlayerID string  `json:"playerId"`
	Seconds  float64 `json:"seconds"`
	Enemy    bool    `json:"enemy"`
}

type Grenade struct {
	Round     int    `json:"round"`
	Kind      string `json:"kind"`
	ThrowerID string `json:"throwerId"`
	Side      string `json:"side"`
	// Thrown is null when the grenade fell from the hand of a dying player,
	// and Landed when it never went off.
	Thrown *Spot   `json:"thrown"`
	Landed *Spot   `json:"landed"`
	Damage int     `json:"damage"`
	Blinds []Blind `json:"blinds"`
}

// NewGrenadesHandler lists the grenades of a demo, or of one of its rounds.
// The list is empty for a demo parsed before grenades were recorded.
func NewGrenadesHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}
		var round *int
		if raw := r.URL.Query().Get("round"); raw != "" {
			number, err := strconv.Atoi(raw)
			if err != nil || number < 1 {
				http.Error(w, "invalid round", http.StatusBadRequest)
				return
			}
			round = &number
		}

		grenades, err := loadGrenades(r.Context(), pool, demoID, round)
		if err != nil {
			log.Printf("failed to load grenades: %v", err)
			http.Error(w, "failed to load grenades", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(grenades); err != nil {
			log.Printf("failed to write grenades response: %v", err)
		}
	}
}

func loadGrenades(ctx context.Context, pool *pgxpool.Pool, demoID int64, round *int) ([]Grenade, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT g.round, g.kind, g.steamid::text, CASE g.team WHEN 'attack' THEN 't' ELSE 'ct' END,
			CASE WHEN g.thrown_seconds IS NOT NULL THEN jsonb_build_object(
				'seconds', g.thrown_seconds, 'x', g.thrown_x, 'y', g.thrown_y, 'z', g.thrown_z, 'callout', g.thrown_callout) END,
			CASE WHEN g.landed_seconds IS NOT NULL THEN jsonb_build_object(
				'seconds', g.landed_seconds, 'x', g.landed_x, 'y', g.landed_y, 'z', g.landed_z, 'callout', g.landed_callout) END,
			g.damage,
			coalesce((
				SELECT jsonb_agg(jsonb_build_object('playerId', b.steamid::text, 'seconds', b.seconds, 'enemy', b.enemy) ORDER BY b.seconds DESC)
				FROM demo_grenade_blinds b
				WHERE b.demo_id = g.demo_id AND b.number = g.number
			), '[]')
		FROM demo_grenades g
		WHERE g.demo_id = $1 AND ($2::int IS NULL OR g.round = $2)
		ORDER BY g.round, coalesce(g.thrown_seconds, g.landed_seconds), g.number`,
		demoID, round,
	)
	if err != nil {
		return nil, err
	}
	grenades, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Grenade])
	if grenades == nil {
		grenades = []Grenade{}
	}
	return grenades, err
}
