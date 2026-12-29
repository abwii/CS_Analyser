package strats

import (
	_ "embed"
	"encoding/json"
	"net/http"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed starter.json
var starterFile []byte

//go:embed starter.fr.json
var frenchFile []byte

// classics are the usual plans of each map, a base for a new book.
var classics = mustParse[[]Strat](starterFile)

// french gives the French of each text of the classic plans.
var french = mustParse[map[string]string](frenchFile)

func mustParse[T any](file []byte) T {
	var parsed T
	if err := json.Unmarshal(file, &parsed); err != nil {
		panic("invalid starter book: " + err.Error())
	}
	return parsed
}

// inFrench is the same plan, with its texts in French.
func inFrench(strat Strat) Strat {
	strat.Name, strat.Description = french[strat.Name], french[strat.Description]
	strat.Roles = slices.Clone(strat.Roles)
	for i := range strat.Roles {
		role := &strat.Roles[i]
		role.Name, role.Task = french[role.Name], french[role.Task]
	}
	return strat
}

// NewStarterHandler copies the classic plans of a map in the book of the team,
// leaving out those it already has, in one language or the other.
func NewStarterHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			MapName  string `json:"mapName"`
			Language string `json:"language"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize)).Decode(&input); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		added, known := int64(0), false
		err := pgx.BeginFunc(r.Context(), pool, func(tx pgx.Tx) error {
			for _, strat := range classics {
				if strat.MapName != input.MapName {
					continue
				}
				known = true
				names := []string{strat.Name, french[strat.Name]}
				if input.Language == "fr" {
					strat = inFrench(strat)
				}
				tag, err := tx.Exec(
					r.Context(),
					`INSERT INTO strats (team_id, map_name, side, type, buy, name, description, roles)
					SELECT $1::bigint, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::jsonb
					WHERE NOT EXISTS (SELECT 1 FROM strats WHERE team_id = $1 AND map_name = $2 AND side = $3 AND name = ANY($9))`,
					pathID(r, "id"), strat.MapName, strat.Side, strat.Type, strat.Buy, strat.Name, strat.Description, strat.Roles, names,
				)
				if err != nil {
					return err
				}
				added += tag.RowsAffected()
			}
			return nil
		})
		if err != nil {
			fail(w, "failed to add the classic plans", err)
			return
		}
		if !known {
			http.Error(w, "there is no classic plan for this map yet", http.StatusNotFound)
			return
		}
		writeJSON(w, http.StatusOK, map[string]int64{"added": added})
	}
}
