package teams

import (
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/dossier"
	"github.com/wbach/cs-analyser/apps/api/internal/matchdata"
)

const (
	lineupSize = 5
	// comparedMatches is how far back changes are looked for. Older matches
	// say nothing of how a team plays today.
	comparedMatches = 60
)

// Lineup is a match with how much of the current roster played it.
type Lineup struct {
	DemoID    string    `json:"demoId"`
	MapName   string    `json:"mapName"`
	PlayedAt  time.Time `json:"playedAt"`
	MatchType string    `json:"matchType"`
	// Missing is how many of the current players were not there, 0 when the
	// roster is not known.
	Missing int `json:"missing"`
	// Others are the players of the match who are not in the roster.
	Others []string `json:"others"`
}

// NewLineupsHandler lists the matches the numbers of a team come from.
func NewLineupsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return withFilter(func(w http.ResponseWriter, r *http.Request, teamID int64, filter demoFilter) {
		rows, err := pool.Query(
			r.Context(),
			`WITH roster AS (SELECT steamid FROM team_members WHERE team_id = $1)
			SELECT d.id::text, coalesce(d.map_name, ''), d.played_at, d.match_type,
				greatest(0, least($8, (SELECT count(*) FROM roster)) - count(*) FILTER (WHERE p.member))::int,
				coalesce(array_agg(p.name ORDER BY p.name) FILTER (WHERE NOT p.member), '{}')
			FROM team_demos($1, $2, $3, $7, $4, $5, NULL, $6) a
			JOIN demos d ON d.id = a.demo_id
			CROSS JOIN LATERAL (
				SELECT coalesce(value ->> 'name', '') AS name, (value ->> 'steamid')::bigint IN (SELECT steamid FROM roster) AS member
				FROM jsonb_array_elements(d.players) WHERE (value ->> 'team_number')::int = a.team_number
			) p
			GROUP BY d.id
			ORDER BY d.played_at DESC, d.id DESC`,
			teamID, filter.viewer, filter.Types, filter.SeasonID, filter.Since, filter.Latest, r.URL.Query().Get("map"), lineupSize,
		)
		lineups := []Lineup{}
		if err == nil {
			lineups, err = pgx.AppendRows(lineups, rows, pgx.RowToStructByPos[Lineup])
		}
		if err != nil {
			log.Printf("failed to load the lineups: %v", err)
			http.Error(w, "failed to load the matches", http.StatusInternalServerError)
			return
		}
		writeJSON(w, lineups)
	})
}

// NewChangesHandler tells what a team does differently in its last matches, on
// one map or on each of them.
func NewChangesHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return withFilter(func(w http.ResponseWriter, r *http.Request, teamID int64, filter demoFilter) {
		if filter.Latest == 0 {
			filter.Latest = comparedMatches
		}
		data, err := matchdata.Load(r.Context(), pool, matchdata.Filter{
			TeamID: teamID, MapName: r.URL.Query().Get("map"), Filter: filter.Filter, Viewer: filter.viewer,
		})
		if err != nil {
			log.Printf("failed to compare the matches of a team: %v", err)
			http.Error(w, "failed to compare the matches", http.StatusInternalServerError)
			return
		}
		writeJSON(w, dossier.Changes(data))
	})
}

func withFilter(next func(w http.ResponseWriter, r *http.Request, teamID int64, filter demoFilter)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		teamID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid team id", http.StatusBadRequest)
			return
		}
		filter, err := demofilter.Parse(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		next(w, r, teamID, demoFilter{filter, access.FromContext(r.Context()).DemoFilter()})
	}
}
