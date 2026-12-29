use crate::demo::{DemoData, Player};
use crate::error::BoxError;
use crate::grenades::Grenade;
use crate::kills::{Fighter, Kill};
use crate::loadouts::PlayerRound;
use crate::replay::ReplayRound;
use crate::spatial::PositionEvent;
use crate::stats::PlayerStats;
use crate::summary::RoundSummary;
use crate::uploads;
use sqlx::{PgConnection, PgPool};

pub struct DemoFile<'a> {
    pub bucket: &'a str,
    pub key: &'a str,
    pub fingerprint: &'a str,
    /// Where its replay is, in the same bucket.
    pub replay_key: &'a str,
}

pub struct SavedDemo {
    pub demo_id: i64,
    /// Replay of an earlier parsing, which nothing uses anymore.
    pub previous_replay_key: Option<String>,
}

pub async fn say_running(pool: &PgPool) -> Result<(), BoxError> {
    sqlx::query("INSERT INTO worker_heartbeat (seen_at) VALUES (now()) ON CONFLICT (only_one) DO UPDATE SET seen_at = now()")
        .execute(pool)
        .await?;
    Ok(())
}

/// The players who erased their data, with the number that replaces each.
pub async fn erased_players(pool: &PgPool, players: &[Player]) -> Result<Vec<(i64, i64)>, BoxError> {
    let erased = sqlx::query_as(
        "SELECT p.steamid, e.alias FROM UNNEST($1::bigint[]) AS p (steamid) JOIN erased_players e ON e.digest = player_digest(p.steamid)",
    )
    .bind(players.iter().map(|player| player.steamid as i64).collect::<Vec<_>>())
    .fetch_all(pool)
    .await?;
    Ok(erased)
}

/// Stores everything read from a demo at once, so that a demo never shows up
/// half-saved. A demo parsed again loses its previous rows: they may belong to
/// rounds or players the parser no longer keeps.
pub async fn save_demo(
    pool: &PgPool,
    file: &DemoFile<'_>,
    data: &DemoData,
    player_stats: &[PlayerStats],
) -> Result<SavedDemo, BoxError> {
    let mut tx = pool.begin().await?;
    let previous_replay_key =
        sqlx::query_scalar::<_, Option<String>>("SELECT replay_key FROM demos WHERE s3_bucket = $1 AND s3_key = $2 FOR UPDATE")
            .bind(file.bucket)
            .bind(file.key)
            .fetch_optional(&mut *tx)
            .await?
            .flatten();
    let demo_id = upsert_demo(&mut tx, file, data).await?;
    for table in ["player_stats", "player_positions", "demo_rounds", "demo_grenades", "demo_kills", "demo_player_rounds"] {
        sqlx::query(&format!("DELETE FROM {table} WHERE demo_id = $1")).bind(demo_id).execute(&mut *tx).await?;
    }
    insert_player_stats(&mut tx, demo_id, player_stats).await?;
    insert_positions(&mut tx, demo_id, &data.positions).await?;
    insert_rounds(&mut tx, demo_id, &data.rounds).await?;
    locate_replays(&mut tx, demo_id, &data.replay.rounds).await?;
    insert_grenades(&mut tx, demo_id, &data.grenades).await?;
    insert_kills(&mut tx, demo_id, &data.duels).await?;
    insert_player_rounds(&mut tx, demo_id, &data.player_rounds).await?;
    uploads::share(&mut *tx, file.bucket, file.key, demo_id).await?;
    sqlx::query("SELECT apply_erasures($1)").bind(demo_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(SavedDemo { demo_id, previous_replay_key })
}

/// The date and type of the match come from the upload. They are left alone
/// when a demo is parsed again: someone may have corrected them since.
async fn upsert_demo(conn: &mut PgConnection, file: &DemoFile<'_>, data: &DemoData) -> Result<i64, BoxError> {
    let players = serde_json::to_value(&data.players)?;
    let kills = serde_json::to_value(&data.kills)?;

    let demo_id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO demos (s3_bucket, s3_key, team_t_score, team_ct_score, winner, players, kills, map_name, fingerprint,
             replay_key, played_at, match_type)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, coalesce(u.played_at, now()), coalesce(u.match_type, 'official')
         FROM (SELECT 1) AS one
         LEFT JOIN demo_uploads u ON u.s3_bucket = $1 AND u.s3_key = $2
         ON CONFLICT (s3_bucket, s3_key) DO UPDATE SET
             team_t_score = EXCLUDED.team_t_score,
             team_ct_score = EXCLUDED.team_ct_score,
             winner = EXCLUDED.winner,
             players = EXCLUDED.players,
             kills = EXCLUDED.kills,
             map_name = EXCLUDED.map_name,
             fingerprint = EXCLUDED.fingerprint,
             replay_key = EXCLUDED.replay_key
         RETURNING id",
    )
    .bind(file.bucket)
    .bind(file.key)
    .bind(data.final_score.team_t_score)
    .bind(data.final_score.team_ct_score)
    .bind(&data.final_score.winner)
    .bind(players)
    .bind(kills)
    .bind(&data.map_name)
    .bind(file.fingerprint)
    .bind(file.replay_key)
    .fetch_one(conn)
    .await?;

    Ok(demo_id)
}

async fn insert_player_stats(conn: &mut PgConnection, demo_id: i64, stats: &[PlayerStats]) -> Result<(), BoxError> {
    for player in stats {
        sqlx::query(
            "INSERT INTO player_stats (demo_id, steamid, kpr, dpr, kast, impact, adr,
                 rounds, deaths, traded_deaths, opening_kills, opening_deaths)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
        )
        .bind(demo_id)
        .bind(player.player_id as i64)
        .bind(player.kpr)
        .bind(player.dpr)
        .bind(player.kast)
        .bind(player.impact)
        .bind(player.adr)
        .bind(player.rounds as i32)
        .bind(player.deaths as i32)
        .bind(player.traded_deaths as i32)
        .bind(player.opening_kills as i32)
        .bind(player.opening_deaths as i32)
        .execute(&mut *conn)
        .await?;
    }

    Ok(())
}

async fn insert_positions(conn: &mut PgConnection, demo_id: i64, positions: &[PositionEvent]) -> Result<(), BoxError> {
    // One statement for the whole demo: there are thousands of rows.
    sqlx::query(
        "INSERT INTO player_positions (demo_id, steamid, round, tick, team, x, y, z, round_seconds, callout)
         SELECT $1, * FROM UNNEST($2::bigint[], $3::int[], $4::bigint[], $5::text[], $6::float8[], $7::float8[], $8::float8[],
             $9::float8[], $10::text[])",
    )
    .bind(demo_id)
    .bind(positions.iter().map(|p| p.player_id as i64).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| p.round as i32).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| p.tick).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| format!("{:?}", p.team).to_lowercase()).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| p.position.x).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| p.position.y).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| p.position.z).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| p.round_seconds()).collect::<Vec<_>>())
    .bind(positions.iter().map(|p| p.callout.clone()).collect::<Vec<_>>())
    .execute(conn)
    .await?;

    Ok(())
}

async fn insert_rounds(conn: &mut PgConnection, demo_id: i64, rounds: &[RoundSummary]) -> Result<(), BoxError> {
    for round in rounds {
        let bomb = round.bomb.as_ref();
        sqlx::query(
            "INSERT INTO demo_rounds (demo_id, round, duration_seconds, winner, end_reason, t_team_number,
                 bomb_site, bomb_planted_seconds, bomb_defused_seconds,
                 t_equipment, t_money, t_buy, ct_equipment, ct_money, ct_buy)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)",
        )
        .bind(demo_id)
        .bind(round.number as i32)
        .bind(round.duration_seconds)
        .bind(round.winner.map(|winner| format!("{winner:?}").to_lowercase()))
        .bind(&round.end_reason)
        .bind(round.t_team_number.map(|side| side as i16))
        .bind(bomb.and_then(|bomb| bomb.site))
        .bind(bomb.map(|bomb| bomb.planted_seconds))
        .bind(bomb.and_then(|bomb| bomb.defused_seconds))
        .bind(round.attack.economy.equipment as i32)
        .bind(round.attack.economy.money as i32)
        .bind(format!("{:?}", round.attack.buy).to_lowercase())
        .bind(round.defense.economy.equipment as i32)
        .bind(round.defense.economy.money as i32)
        .bind(format!("{:?}", round.defense.buy).to_lowercase())
        .execute(&mut *conn)
        .await?;
    }

    Ok(())
}

async fn locate_replays(conn: &mut PgConnection, demo_id: i64, rounds: &[ReplayRound]) -> Result<(), BoxError> {
    sqlx::query(
        "UPDATE demo_rounds r SET replay_offset = found.start, replay_length = found.length
         FROM UNNEST($2::int[], $3::int[], $4::int[]) AS found (round, start, length)
         WHERE r.demo_id = $1 AND r.round = found.round",
    )
    .bind(demo_id)
    .bind(rounds.iter().map(|round| round.number as i32).collect::<Vec<_>>())
    .bind(rounds.iter().map(|round| round.offset as i32).collect::<Vec<_>>())
    .bind(rounds.iter().map(|round| round.length as i32).collect::<Vec<_>>())
    .execute(conn)
    .await?;
    Ok(())
}

async fn insert_grenades(conn: &mut PgConnection, demo_id: i64, grenades: &[Grenade]) -> Result<(), BoxError> {
    for (index, grenade) in grenades.iter().enumerate() {
        let number = index as i32 + 1;
        let mut query = sqlx::query(
            "INSERT INTO demo_grenades (demo_id, number, round, kind, steamid, team, damage,
                 thrown_seconds, thrown_x, thrown_y, thrown_z, thrown_callout,
                 landed_seconds, landed_x, landed_y, landed_z, landed_callout,
                 throw_style, throw_strength, crouched, from_x, from_y, from_z, steady, pitch, yaw)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22,
                 $23, $24, $25, $26)",
        )
        .bind(demo_id)
        .bind(number)
        .bind(grenade.round as i32)
        .bind(format!("{:?}", grenade.kind).to_lowercase())
        .bind(grenade.thrower_id as i64)
        .bind(format!("{:?}", grenade.team).to_lowercase())
        .bind(grenade.damage as i32);
        for spot in [&grenade.thrown, &grenade.landed] {
            let spot = spot.as_ref();
            query = query
                .bind(spot.map(|spot| spot.seconds))
                .bind(spot.map(|spot| spot.position.x))
                .bind(spot.map(|spot| spot.position.y))
                .bind(spot.map(|spot| spot.position.z))
                .bind(spot.and_then(|spot| spot.callout.as_deref()));
        }
        let throw = grenade.throw.as_ref();
        query
            .bind(throw.map(|throw| throw.style.name()))
            .bind(throw.and_then(|throw| throw.strength).map(|strength| strength.name()))
            .bind(throw.map(|throw| throw.crouched))
            .bind(throw.map(|throw| throw.from.x))
            .bind(throw.map(|throw| throw.from.y))
            .bind(throw.map(|throw| throw.from.z))
            .bind(throw.map(|throw| throw.steady))
            .bind(throw.map(|throw| throw.pitch))
            .bind(throw.map(|throw| throw.yaw))
            .execute(&mut *conn)
            .await?;

        for blind in &grenade.blinds {
            sqlx::query(
                "INSERT INTO demo_grenade_blinds (demo_id, number, steamid, seconds, enemy) VALUES ($1, $2, $3, $4, $5)",
            )
            .bind(demo_id)
            .bind(number)
            .bind(blind.player_id as i64)
            .bind(blind.seconds)
            .bind(blind.enemy)
            .execute(&mut *conn)
            .await?;
        }
    }

    Ok(())
}

async fn insert_kills(conn: &mut PgConnection, demo_id: i64, kills: &[Kill]) -> Result<(), BoxError> {
    for (index, kill) in kills.iter().enumerate() {
        let mut query = sqlx::query(
            "INSERT INTO demo_kills (demo_id, number, round, seconds, weapon, headshot, assister_steamid, flash_assist,
                 attacker_steamid, attacker_team, attacker_x, attacker_y, attacker_z, attacker_callout,
                 victim_steamid, victim_team, victim_x, victim_y, victim_z, victim_callout, victim_weapon)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)",
        )
        .bind(demo_id)
        .bind(index as i32 + 1)
        .bind(kill.round as i32)
        .bind(kill.seconds)
        .bind(&kill.weapon)
        .bind(kill.headshot)
        .bind(kill.assister_id.map(|id| id as i64))
        .bind(kill.flash_assist);
        for fighter in [kill.attacker.as_ref(), Some(&kill.victim)] {
            let position = fighter.and_then(|fighter: &Fighter| fighter.position);
            query = query
                .bind(fighter.map(|fighter| fighter.player_id as i64))
                .bind(fighter.map(|fighter| format!("{:?}", fighter.team).to_lowercase()))
                .bind(position.map(|position| position.x))
                .bind(position.map(|position| position.y))
                .bind(position.map(|position| position.z))
                .bind(fighter.and_then(|fighter| fighter.callout.as_deref()));
        }
        query.bind(&kill.victim_weapon).execute(&mut *conn).await?;
    }

    Ok(())
}

async fn insert_player_rounds(conn: &mut PgConnection, demo_id: i64, rounds: &[PlayerRound]) -> Result<(), BoxError> {
    for round in rounds {
        sqlx::query(
            "INSERT INTO demo_player_rounds (demo_id, round, steamid, team, equipment, money, primary_weapon, unused_utility,
                 bursts, still_bursts, sights, level_sights)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
        )
        .bind(demo_id)
        .bind(round.round as i32)
        .bind(round.player_id as i64)
        .bind(format!("{:?}", round.team).to_lowercase())
        .bind(round.equipment as i32)
        .bind(round.money as i32)
        .bind(&round.primary_weapon)
        .bind(round.unused_utility.map(|value| value as i32))
        .bind(round.aim.map(|aim| aim.bursts as i32))
        .bind(round.aim.map(|aim| aim.still_bursts as i32))
        .bind(round.aim.map(|aim| aim.sights as i32))
        .bind(round.aim.map(|aim| aim.level_sights as i32))
        .execute(&mut *conn)
        .await?;
    }

    Ok(())
}
