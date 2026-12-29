package personal

import (
	"encoding/json"
	"log"
	"net/http"

	"github.com/jackc/pgx/v5"
)

// sections are the parts of an export, each a list. Other people are left out:
// their SteamIDs and names are not the viewer's to take away.
var sections = []struct{ name, query string }{
	{"account", "SELECT $1::bigint::text AS steam_id, coalesce((SELECT profile_public FROM player_settings WHERE steamid = $1), false) AS profile_public"},
	{"teams", "SELECT t.name, m.role, m.created_at AS since FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.steamid = $1 AND m.role IS NOT NULL ORDER BY m.id"},
	{"goals", "SELECT t.name AS team, g.stat, g.target, g.due_on, g.created_at FROM goals g JOIN teams t ON t.id = g.team_id WHERE g.steamid = $1 ORDER BY g.id"},
	{"practices", `SELECT t.name AS team, p.scheduled_at, p.map_name, a.answer FROM practice_presence a
		JOIN practices p ON p.id = a.practice_id JOIN teams t ON t.id = p.team_id WHERE a.steamid = $1 ORDER BY p.scheduled_at`},
	{"computersSendingDemos", "SELECT name, match_type, created_at, last_used_at FROM upload_tokens WHERE steamid = $1 ORDER BY id"},
	{"unfinishedUploads", "SELECT file_name, played_at, created_at FROM part_uploads WHERE steamid = $1 AND completed_at IS NULL ORDER BY created_at"},
	{"notesWritten", "SELECT demo_id, round, seconds, text, shapes, status, created_at FROM review_notes WHERE author_steamid = $1 ORDER BY id"},
	{"notesAboutYou", "SELECT demo_id, round, seconds, text, shapes, status, created_at FROM review_notes WHERE player_steamid = $1 AND author_steamid IS DISTINCT FROM $1 ORDER BY id"},
	{"matches", `SELECT d.id AS demo_id, d.played_at, d.map_name, d.match_type,
			(SELECT p ->> 'name' FROM jsonb_array_elements(d.players) p WHERE (p ->> 'steamid')::bigint = $1 LIMIT 1) AS nickname,
			s.rounds, s.deaths, s.kpr, s.dpr, s.kast, s.impact, s.adr, s.traded_deaths, s.opening_kills, s.opening_deaths
		FROM player_stats s JOIN demos d ON d.id = s.demo_id WHERE s.steamid = $1 ORDER BY d.played_at, d.id`},
	{"rounds", `SELECT demo_id, round, team, money, equipment, primary_weapon, unused_utility, bursts, still_bursts, sights, level_sights
		FROM demo_player_rounds WHERE steamid = $1 ORDER BY demo_id, round`},
	{"kills", `SELECT demo_id, round, seconds, weapon, headshot, attacker_team AS team, attacker_x AS x, attacker_y AS y, attacker_z AS z, attacker_callout AS place
		FROM demo_kills WHERE attacker_steamid = $1 ORDER BY demo_id, number`},
	{"assists", "SELECT demo_id, round, seconds, flash_assist FROM demo_kills WHERE assister_steamid = $1 ORDER BY demo_id, number"},
	{"deaths", `SELECT demo_id, round, seconds, victim_weapon AS weapon, headshot, victim_team AS team, victim_x AS x, victim_y AS y, victim_z AS z, victim_callout AS place
		FROM demo_kills WHERE victim_steamid = $1 ORDER BY demo_id, number`},
	{"grenades", `SELECT demo_id, round, kind, team, thrown_seconds, thrown_x, thrown_y, thrown_z, thrown_callout, landed_seconds, landed_x, landed_y, landed_z, landed_callout,
			damage, throw_style, throw_strength, crouched, from_x, from_y, from_z, steady, pitch, yaw
		FROM demo_grenades WHERE steamid = $1 ORDER BY demo_id, number`},
	{"blinded", `SELECT b.demo_id, g.round, b.seconds, b.enemy FROM demo_grenade_blinds b
		JOIN demo_grenades g ON g.demo_id = b.demo_id AND g.number = b.number WHERE b.steamid = $1 ORDER BY b.demo_id, b.number`},
	{"positions", "SELECT demo_id, round, round_seconds AS seconds, team, x, y, z, callout AS place FROM player_positions WHERE steamid = $1 ORDER BY demo_id, tick"},
}

// Export gives the viewer everything stored about them, in one file.
func (h Handler) Export(w http.ResponseWriter, r *http.Request) {
	steamID, ok := signedIn(w, r)
	if !ok {
		return
	}
	export := map[string]json.RawMessage{}
	// One snapshot, so that the parts agree with each other.
	err := pgx.BeginTxFunc(r.Context(), h.Pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		for _, section := range sections {
			var rows json.RawMessage
			if err := tx.QueryRow(r.Context(), "SELECT coalesce(json_agg(part), '[]') FROM ("+section.query+") part", steamID).Scan(&rows); err != nil {
				return err
			}
			export[section.name] = rows
		}
		return nil
	})
	if err != nil {
		fail(w, "failed to gather your data", err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="cs-analyser-data.json"`)
	if err := json.NewEncoder(w).Encode(export); err != nil {
		log.Printf("failed to write an export: %v", err)
	}
}
