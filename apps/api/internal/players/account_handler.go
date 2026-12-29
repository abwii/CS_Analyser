package players

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/wbach/cs-analyser/apps/api/internal/access"
)

const minSearchLength = 2
const maxSearchResults = 10

type Account struct {
	Admin bool `json:"admin"`
	// PlayerID is null for an administrator signed in without Steam.
	PlayerID       *string `json:"playerId"`
	ProfilePublic  bool    `json:"profilePublic"`
	CanCreateTeams bool    `json:"canCreateTeams"`
	// Erased tells that the demos sent from now on hide this player.
	Erased bool `json:"erased"`
}

// NewAccountHandler tells the web app who is signed in.
func NewAccountHandler(pool *pgxpool.Pool, openTeamCreation bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		account := Account{Admin: viewer.Admin, CanCreateTeams: viewer.Admin || openTeamCreation}
		if viewer.SteamID != 0 {
			id := strconv.FormatInt(viewer.SteamID, 10)
			account.PlayerID = &id
			err := pool.QueryRow(r.Context(), `SELECT coalesce((SELECT profile_public FROM player_settings WHERE steamid = $1), false),
				EXISTS (SELECT 1 FROM erased_players WHERE digest = player_digest($1))`, viewer.SteamID).
				Scan(&account.ProfilePublic, &account.Erased)
			if err != nil {
				log.Printf("failed to load account: %v", err)
				http.Error(w, "failed to load account", http.StatusInternalServerError)
				return
			}
		}
		writeJSON(w, account)
	}
}

// NewUpdateAccountHandler lets players open or close their own profile.
func NewUpdateAccountHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		viewer := access.FromContext(r.Context())
		if viewer.SteamID == 0 {
			http.Error(w, "sign in with Steam first", http.StatusForbidden)
			return
		}
		var input struct {
			ProfilePublic *bool `json:"profilePublic"`
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil || input.ProfilePublic == nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if _, err := pool.Exec(
			r.Context(),
			`INSERT INTO player_settings (steamid, profile_public) VALUES ($1, $2)
			ON CONFLICT (steamid) DO UPDATE SET profile_public = EXCLUDED.profile_public`,
			viewer.SteamID, *input.ProfilePublic,
		); err != nil {
			log.Printf("failed to update account: %v", err)
			http.Error(w, "failed to update account", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

type SearchResult struct {
	PlayerID string `json:"playerId"`
	Name     string `json:"name"`
}

// NewSearchHandler finds players by nickname, among those whose profile the
// viewer can open.
func NewSearchHandler(pool *pgxpool.Pool) http.HandlerFunc {
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return func(w http.ResponseWriter, r *http.Request) {
		text := strings.TrimSpace(r.URL.Query().Get("search"))
		if len([]rune(text)) < minSearchLength {
			http.Error(w, "search needs at least 2 characters", http.StatusBadRequest)
			return
		}
		viewer := access.FromContext(r.Context())
		rows, err := pool.Query(
			r.Context(),
			`SELECT steamid, name FROM (
				SELECT DISTINCT ON (p.value ->> 'steamid') p.value ->> 'steamid' AS steamid, p.value ->> 'name' AS name, d.played_at
				FROM demos d
				CROSS JOIN LATERAL jsonb_array_elements(d.players) AS p (value)
				WHERE can_see_demo(d.id, $1) OR (p.value ->> 'steamid')::bigint = $1
					OR EXISTS (SELECT 1 FROM player_settings s WHERE s.steamid = (p.value ->> 'steamid')::bigint AND s.profile_public)
				ORDER BY p.value ->> 'steamid', d.played_at DESC
			) AS latest
			WHERE name ILIKE '%' || $2 || '%'
			ORDER BY name ILIKE $2 || '%' DESC, played_at DESC
			LIMIT $3`,
			viewer.DemoFilter(), escape.Replace(text), maxSearchResults,
		)
		results := []SearchResult{}
		if err == nil {
			results, err = pgx.AppendRows(results, rows, pgx.RowToStructByPos[SearchResult])
		}
		if err != nil {
			log.Printf("failed to search players: %v", err)
			http.Error(w, "failed to search players", http.StatusInternalServerError)
			return
		}
		writeJSON(w, results)
	}
}
