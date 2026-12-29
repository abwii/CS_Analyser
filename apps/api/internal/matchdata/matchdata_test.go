package matchdata

import (
	"context"
	"testing"

	"github.com/wbach/cs-analyser/apps/api/internal/demofilter"
	"github.com/wbach/cs-analyser/apps/api/internal/testdb"
)

// The team ends the match on the T side, having started on the CT side.
const seed = `
INSERT INTO teams (id, name) VALUES (1, 'Team');
INSERT INTO team_members (team_id, steamid) VALUES (1, 11), (1, 12), (1, 13);
INSERT INTO demos (id, s3_bucket, s3_key, team_t_score, team_ct_score, players, kills, map_name) VALUES
	(1, 'b', 'one', 1, 1, '[{"steamid": 11, "name": "a", "team_number": 2}, {"steamid": 12, "name": "b", "team_number": 2},
		{"steamid": 13, "name": "c", "team_number": 2}, {"steamid": 21, "name": "x", "team_number": 3}]', '[]', 'de_nuke');
INSERT INTO demo_rounds (demo_id, round, duration_seconds, winner, end_reason, t_team_number, bomb_site, bomb_planted_seconds,
	t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy) VALUES
	(1, 1, 90, 'defense', 'ct_killed', 3, NULL, NULL, 4000, 0, 'pistol', 4100, 0, 'pistol'),
	(1, 2, 80, 'attack', 'bomb_exploded', 2, 'A', 40, 25000, 0, 'full', 9000, 0, 'eco'),
	(1, 3, 80, 'attack', 'bomb_exploded', NULL, NULL, NULL, 25000, 0, 'full', 9000, 0, 'eco');
INSERT INTO demo_player_rounds (demo_id, round, steamid, team, equipment, money, primary_weapon, unused_utility, bursts, still_bursts) VALUES
	(1, 2, 11, 'attack', 5000, 100, 'AWP', NULL, 4, 3), (1, 2, 21, 'defense', 1000, 100, NULL, 300, NULL, NULL);
INSERT INTO demo_kills (demo_id, number, round, seconds, headshot, attacker_steamid, attacker_team, attacker_x, attacker_y, attacker_z,
	victim_steamid, victim_team, flash_assist, victim_weapon) VALUES
	(1, 1, 2, 30, true, 11, 'attack', 1, 2, 3, 21, 'defense', false, 'deagle'), (1, 2, 2, 35, false, NULL, NULL, NULL, NULL, NULL, 12, 'attack', false, NULL);
INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr) VALUES (1, 11, 1, 1, 1, 1, 1);
INSERT INTO demo_grenades (demo_id, number, round, kind, steamid, team, damage, thrown_seconds, thrown_x, thrown_y, thrown_z, thrown_callout) VALUES
	(1, 1, 2, 'flash', 11, 'attack', 0, 12, 1, 2, 3, 'Lobby');
INSERT INTO demo_grenade_blinds (demo_id, number, steamid, seconds, enemy) VALUES (1, 1, 21, 2.5, true);
INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z, round_seconds, callout) VALUES
	(1, 11, 2, 100, 'attack', 1, 2, 3, 0, 'TSpawn'), (1, 11, 2, 228, 'attack', 4, 5, 6, 2, 'Lobby');`

func TestLoad(t *testing.T) {
	pool := testdb.New(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, seed); err != nil {
		t.Fatal(err)
	}
	filter := Filter{TeamID: 1, MapName: "de_nuke", Filter: demofilter.Filter{Types: []string{"official"}}}

	data, err := Load(ctx, pool, filter)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Rounds) != 2 || data.Demos() != 1 || data.Names[11] != "a" {
		t.Fatalf("unexpected dataset: %+v", data)
	}
	first, second := data.Rounds[0], data.Rounds[1]
	if first.Side != CT || !first.Won || first.Site != "" || first.Buy != Pistol {
		t.Errorf("unexpected first round: %+v", first)
	}
	if second.Side != T || !second.Won || second.Buy != Full || second.EnemyBuy != Eco || second.Site != "A" || *second.Planted != 40 {
		t.Errorf("unexpected second round: %+v", second)
	}
	if len(second.Players) != 2 || len(second.OwnPlayers()) != 1 || second.Players[0].PrimaryWeapon != "AWP" || *second.Players[1].UnusedUtility != 300 ||
		*second.Players[0].Aim != (Aim{Bursts: 4, StillBursts: 3}) || second.Players[1].Aim != nil {
		t.Errorf("unexpected players: %+v", second.Players)
	}
	if opening := second.OpeningKill(); opening == nil || opening.Victim.SteamID != 21 || *opening.Attacker.At != (Point{1, 2, 3}) {
		t.Errorf("unexpected opening kill: %+v", opening)
	}
	if len(second.Kills) != 2 || second.Kills[1].Attacker != nil || second.Kills[1].Victim.At != nil {
		t.Errorf("unexpected kills: %+v", second.Kills)
	}
	flash := second.Grenades[0]
	if flash.Thrown.Callout != "Lobby" || flash.Landed != nil || len(flash.Blinds) != 1 || !flash.Blinds[0].Enemy {
		t.Errorf("unexpected grenade: %+v", flash)
	}
	if track := second.Tracks[11]; len(track) != 2 || track[1].Seconds != 2 || len(first.Tracks) != 0 {
		t.Errorf("unexpected track: %+v", track)
	}

	if data, err = LoadPlayer(ctx, pool, PlayerFilter{SteamID: 11, Matches: 5, Types: []string{"official"}, NoTracks: true}); err != nil {
		t.Fatal(err)
	}
	if len(data.Rounds) != 1 || data.Rounds[0].Side != T || data.Rounds[0].Kills[0].VictimWeapon != "deagle" || len(data.Rounds[0].Tracks) != 0 {
		t.Errorf("unexpected rounds of a player: %+v", data.Rounds)
	}
	if data, err = LoadPlayer(ctx, pool, PlayerFilter{SteamID: 11, Matches: 5, Types: []string{"scrim"}}); err != nil || len(data.Rounds) != 0 {
		t.Errorf("expected no scrim, got %d rounds, %v", len(data.Rounds), err)
	}

	stranger := int64(99)
	filter.Viewer = &stranger
	if data, err = Load(ctx, pool, filter); err != nil || len(data.Rounds) != 0 {
		t.Fatalf("a stranger must see nothing, got %d rounds, %v", len(data.Rounds), err)
	}
}
