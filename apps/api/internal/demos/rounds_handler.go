package demos

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Bomb is set on the rounds where it was planted. Times are in seconds since
// the end of the freeze time.
type Bomb struct {
	Site           *string  `json:"site"`
	PlantedSeconds float64  `json:"plantedSeconds"`
	DefusedSeconds *float64 `json:"defusedSeconds"`
}

// TeamBuy is what a side owned once it had bought.
type TeamBuy struct {
	Buy       string `json:"buy"`
	Equipment int    `json:"equipment"`
	Money     int    `json:"money"`
}

type Round struct {
	Round           int     `json:"round"`
	DurationSeconds float64 `json:"durationSeconds"`
	Winner          *string `json:"winner"`
	EndReason       *string `json:"endReason"`
	// TTeamNumber tells which team played T, named by the side it ended the
	// match on, like Player.TeamNumber.
	TTeamNumber *int    `json:"tTeamNumber"`
	Bomb        *Bomb   `json:"bomb"`
	T           TeamBuy `json:"t"`
	CT          TeamBuy `json:"ct"`
}

// NewRoundsHandler lists the rounds of a demo. The list is empty for a demo
// parsed before rounds were recorded.
func NewRoundsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		demoID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid demo id", http.StatusBadRequest)
			return
		}

		rounds, err := loadRounds(r.Context(), pool, demoID)
		if err != nil {
			log.Printf("failed to load rounds: %v", err)
			http.Error(w, "failed to load rounds", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		if err := json.NewEncoder(w).Encode(rounds); err != nil {
			log.Printf("failed to write rounds response: %v", err)
		}
	}
}

func loadRounds(ctx context.Context, pool *pgxpool.Pool, demoID int64) ([]Round, error) {
	rows, err := pool.Query(
		ctx,
		`SELECT round, duration_seconds, CASE winner WHEN 'attack' THEN 't' WHEN 'defense' THEN 'ct' END, end_reason,
			t_team_number, bomb_site, bomb_planted_seconds, bomb_defused_seconds,
			t_buy, t_equipment, t_money, ct_buy, ct_equipment, ct_money
		FROM demo_rounds
		WHERE demo_id = $1
		ORDER BY round`,
		demoID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	rounds := []Round{}
	for rows.Next() {
		var round Round
		var bomb Bomb
		var plantedSeconds *float64
		if err := rows.Scan(
			&round.Round, &round.DurationSeconds, &round.Winner, &round.EndReason,
			&round.TTeamNumber, &bomb.Site, &plantedSeconds, &bomb.DefusedSeconds,
			&round.T.Buy, &round.T.Equipment, &round.T.Money, &round.CT.Buy, &round.CT.Equipment, &round.CT.Money,
		); err != nil {
			return nil, err
		}
		if plantedSeconds != nil {
			bomb.PlantedSeconds = *plantedSeconds
			round.Bomb = &bomb
		}
		rounds = append(rounds, round)
	}
	return rounds, rows.Err()
}
