use std::collections::HashSet;

use crate::aim;
use crate::error::BoxError;
use crate::grenades::{self, Grenade, GrenadeKind, GRENADE_EVENTS};
use crate::kills::{self, Kill};
use crate::loadouts::{self, PlayerRound};
use crate::replay::{self, ProjectileSample, Replay, Sample, BOMB_EVENTS};
use crate::rounds::{Timeline, TOTAL_ROUNDS_PLAYED};
use crate::spatial::{self, Team};
use crate::stats;
use crate::summary;
use crate::throws;
use ahash::AHashMap;
use demoparser2::first_pass::parser_settings::{rm_user_friendly_names, ParserInputs};
use demoparser2::first_pass::prop_controller::{
    PropInfo, ENTITY_ID_ID, GRENADE_TYPE_ID, GRENADE_X, GRENADE_Y, GRENADE_Z, IS_ALIVE_ID, PLAYER_X_ID, PLAYER_Y_ID,
    PLAYER_Z_ID, STEAMID_ID, TICK_ID,
};
use demoparser2::parse_demo::{DemoOutput, Parser, ParsingMode};
use demoparser2::second_pass::game_events::{EventField, GameEvent};
use demoparser2::second_pass::parser_settings::create_huffman_lookup_table;
use demoparser2::second_pass::variants::{PropColumn, VarVec, Variant};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Player {
    pub steamid: u64,
    pub name: String,
    pub team_number: i32,
}

#[derive(Debug, Serialize)]
pub struct KillEvent {
    pub round: u32,
    pub tick: i32,
    pub attacker_steamid: Option<u64>,
    pub attacker_name: Option<String>,
    pub victim_steamid: Option<u64>,
    pub victim_name: Option<String>,
    pub weapon: Option<String>,
    pub headshot: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct FinalScore {
    pub team_t_score: i32,
    pub team_ct_score: i32,
    pub winner: Option<String>,
}

pub struct DemoData {
    pub players: Vec<Player>,
    pub final_score: FinalScore,
    pub kills: Vec<KillEvent>,
    pub match_events: Vec<stats::MatchEvent>,
    pub positions: Vec<spatial::PositionEvent>,
    pub rounds: Vec<summary::RoundSummary>,
    pub grenades: Vec<Grenade>,
    pub duels: Vec<Kill>,
    pub player_rounds: Vec<PlayerRound>,
    pub replay: Replay,
    pub map_name: Option<String>,
}

const ROUND_EVENTS: [&str; 8] = [
    "player_death",
    "player_hurt",
    "round_start",
    "round_freeze_end",
    "round_end",
    "cs_win_panel_match",
    "bomb_planted",
    "bomb_defused",
];

const TEAM_ROUNDS_TOTAL: &str = "team_rounds_total";
pub(crate) const LAST_PLACE_NAME: &str = "last_place_name";
const EQUIPMENT_VALUE: &str = "current_equip_value";
const MONEY: &str = "balance";
const INVENTORY: &str = "inventory";
const HEALTH: &str = "health";
const PITCH: &str = "pitch";
const YAW: &str = "yaw";
const AIRBORNE: &str = "is_airborne";
const DUCK_AMOUNT: &str = "duck_amount";
const BLIND_SECONDS: &str = "flash_duration";
const ACTIVE_WEAPON: &str = "active_weapon_name";
const SEEN_BY: &str = "approximate_spotted_by";
const TEAM_NUM_TERRORIST: i64 = 2;
const TEAM_NUM_CT: i64 = 3;

/// What to read from a demo in one go.
#[derive(Default)]
struct Pass<'a> {
    player_props: &'a [&'a str],
    other_props: &'a [&'a str],
    events: Vec<&'a str>,
    ticks: Vec<i32>,
    projectiles: bool,
}

/// demoparser2 collects either events, or the state of players, or the position
/// of grenades (second_pass/collect_data.rs: collect_entities returns early in
/// the other cases), so each needs its own pass over the same bytes.
fn read(demo_bytes: &[u8], pass: Pass) -> Result<DemoOutput, BoxError> {
    let to_strings = |names: &[&str]| -> Vec<String> { names.iter().map(|name| name.to_string()).collect() };
    let player_names = to_strings(pass.player_props);
    let other_names = to_strings(pass.other_props);
    let wanted_player_props = rm_user_friendly_names(&player_names)?;
    let wanted_other_props = rm_user_friendly_names(&other_names)?;

    let mut real_name_to_og_name = AHashMap::default();
    let players = wanted_player_props.iter().zip(&player_names);
    let others = wanted_other_props.iter().zip(&other_names);
    for (real_name, friendly_name) in players.chain(others) {
        real_name_to_og_name.insert(real_name.clone(), friendly_name.clone());
    }

    let huffman_lookup_table = create_huffman_lookup_table();
    let settings = ParserInputs {
        real_name_to_og_name,
        wanted_players: vec![],
        wanted_player_props,
        wanted_other_props,
        wanted_prop_states: AHashMap::default(),
        wanted_events: to_strings(&pass.events),
        parse_ents: true,
        wanted_ticks: pass.ticks,
        parse_projectiles: pass.projectiles,
        parse_grenades: false,
        parse_weapons: false,
        only_header: true,
        list_props: false,
        only_convars: false,
        huffman_lookup_table: &huffman_lookup_table,
        order_by_steamid: !pass.projectiles,
        fallback_bytes: None,
    };
    Ok(Parser::new(settings, ParsingMode::Normal).parse_demo(demo_bytes).map_err(|e| format!("{e}"))?)
}

pub fn extract(demo_bytes: &[u8]) -> Result<DemoData, BoxError> {
    let output = read(
        demo_bytes,
        Pass {
            player_props: &["X", "Y", "Z", "team_num", "velocity_X", "velocity_Y", LAST_PLACE_NAME],
            other_props: &[TEAM_ROUNDS_TOTAL, TOTAL_ROUNDS_PLAYED],
            events: ROUND_EVENTS.iter().chain(&GRENADE_EVENTS).chain(&BOMB_EVENTS).copied().collect(),
            ..Pass::default()
        },
    )?;
    let timeline = Timeline::from_events(&output.game_events);
    let mut duels = kills::extract_kills(&timeline, &output.game_events);

    let position_output = read(
        demo_bytes,
        Pass {
            player_props: &["X", "Y", "Z", "team_num", "is_alive", LAST_PLACE_NAME, EQUIPMENT_VALUE, MONEY, INVENTORY],
            ticks: wanted_ticks(&timeline, &output.game_events),
            ..Pass::default()
        },
    )?;
    let replay_ticks = replay::wanted_ticks(&timeline);
    let state_ticks = sorted(
        replay_ticks
            .iter()
            .copied()
            .chain(grenades::wanted_ticks(&output.game_events))
            .chain(throws::state_ticks(&output.game_events)),
    );
    let replay_output = read(
        demo_bytes,
        Pass {
            player_props: &["X", "Y", "Z", "team_num", "is_alive", HEALTH, PITCH, YAW, AIRBORNE, DUCK_AMOUNT, ACTIVE_WEAPON, BLIND_SECONDS, SEEN_BY],
            ticks: state_ticks,
            ..Pass::default()
        },
    )?;
    let projectile_ticks = sorted(replay_ticks.iter().copied().chain(throws::projectile_ticks(&output.game_events)));
    let projectile_output =
        read(demo_bytes, Pass { ticks: projectile_ticks, projectiles: true, ..Pass::default() })?;

    let mut players_by_steamid: AHashMap<u64, Player> = AHashMap::default();
    for meta in &output.player_md {
        if let (Some(steamid), Some(name), Some(team_number)) =
            (meta.steamid, meta.name.clone(), meta.team_number)
        {
            if steamid != 0 {
                players_by_steamid.insert(steamid, Player { steamid, name, team_number });
            }
        }
    }
    let mut players: Vec<Player> = players_by_steamid.into_values().collect();
    players.sort_by_key(|p| p.steamid);

    let mut kills: Vec<KillEvent> = output
        .game_events
        .iter()
        .filter(|event| event.name == "player_death")
        .filter_map(|event| Some((event, timeline.round_at(event.tick)?)))
        .map(|(event, round)| KillEvent {
            round: round.number,
            tick: event.tick,
            attacker_steamid: field_u64(&event.fields, "attacker_steamid"),
            attacker_name: field_string(&event.fields, "attacker_name"),
            victim_steamid: field_u64(&event.fields, "user_steamid"),
            victim_name: field_string(&event.fields, "user_name"),
            weapon: field_string(&event.fields, "weapon"),
            headshot: field_bool(&event.fields, "headshot"),
        })
        .collect();
    kills.sort_by_key(|k| k.tick);

    let final_score = extract_final_score(&output.game_events);

    let match_events = extract_match_events(&output.game_events, &timeline);
    let positions = extract_positions(&position_output, &timeline);
    let mut player_rounds = loadouts::summarize_player_rounds(&positions, &duels);
    let positions = spatial::sample_positions(positions);
    let rounds = summary::summarize_rounds(&timeline, &output.game_events, &positions, &players);
    let mut samples = extract_samples(&replay_output);
    let mut projectiles = extract_projectiles(&projectile_output);
    kills::arm_victims(&mut duels, &timeline, &samples);
    let grenades = grenades::extract_grenades(&timeline, &output.game_events, &positions, &samples, &projectiles);
    if let Some(aims) = aim::measure(&timeline, &output.game_events, &samples) {
        for round in &mut player_rounds {
            round.aim = Some(aims.get(&(round.round, round.player_id)).copied().unwrap_or_default());
        }
    }
    // The replay has its own pace, whatever was read around the throws.
    let replay_ticks: HashSet<i32> = replay_ticks.into_iter().collect();
    samples.retain(|sample| replay_ticks.contains(&sample.tick));
    projectiles.retain(|sample| replay_ticks.contains(&sample.tick));
    let replay = replay::build(&replay::Sources {
        timeline: &timeline,
        samples: &samples,
        projectiles: &projectiles,
        kills: &duels,
        grenades: &grenades,
        game_events: &output.game_events,
        positions: &positions,
    })?;
    let map_name = output.header.as_ref().and_then(|header| header.get("map_name").cloned());

    Ok(DemoData {
        players,
        final_score,
        kills,
        match_events,
        positions,
        rounds,
        grenades,
        duels,
        player_rounds,
        replay,
        map_name,
    })
}

fn sorted(ticks: impl Iterator<Item = i32>) -> Vec<i32> {
    let mut ticks: Vec<i32> = ticks.collect();
    ticks.sort_unstable();
    ticks.dedup();
    ticks
}

fn extract_final_score(game_events: &[GameEvent]) -> FinalScore {
    let last_round_end = game_events
        .iter()
        .filter(|event| event.name == "round_end")
        .max_by_key(|event| event.tick);

    match last_round_end {
        Some(event) => FinalScore {
            team_t_score: field_i64(&event.fields, "t_team_rounds_total").unwrap_or(0) as i32,
            team_ct_score: field_i64(&event.fields, "ct_team_rounds_total").unwrap_or(0) as i32,
            winner: field_string(&event.fields, "winner"),
        },
        None => FinalScore { team_t_score: 0, team_ct_score: 0, winner: None },
    }
}

fn extract_match_events(game_events: &[GameEvent], timeline: &Timeline) -> Vec<stats::MatchEvent> {
    let mut events = Vec::new();

    // Opening duels depend on the order of kills within a round, and the
    // parser does not guarantee events come out sorted.
    let mut game_events: Vec<&GameEvent> = game_events.iter().collect();
    game_events.sort_by_key(|event| event.tick);

    for event in game_events {
        let round = match timeline.round_at(event.tick) {
            Some(round) => round.number,
            None => continue,
        };
        match event.name.as_str() {
            "player_death" => {
                let victim_id = match field_u64(&event.fields, "user_steamid") {
                    Some(id) => id,
                    None => continue,
                };
                let victim_team = field_i64(&event.fields, "user_team_num").map(|team| team as u8);
                let attacker_id = field_u64(&event.fields, "attacker_steamid");
                let attacker_team = field_i64(&event.fields, "attacker_team_num").map(|team| team as u8);
                let assister_id = field_u64(&event.fields, "assister_steamid");

                events.push(stats::MatchEvent::Kill(stats::KillEvent {
                    round,
                    tick: event.tick,
                    attacker_id,
                    attacker_team,
                    victim_id,
                    victim_team,
                    assister_id,
                }));
            }
            "player_hurt" => {
                let attacker_id = match field_u64(&event.fields, "attacker_steamid") {
                    Some(id) => id,
                    None => continue,
                };
                let victim_id = match field_u64(&event.fields, "user_steamid") {
                    Some(id) => id,
                    None => continue,
                };
                let attacker_team = field_i64(&event.fields, "attacker_team_num").map(|team| team as u8);
                let victim_team = field_i64(&event.fields, "user_team_num").map(|team| team as u8);
                let damage = field_i64(&event.fields, "dmg_health").unwrap_or(0).max(0) as u32;

                events.push(stats::MatchEvent::Damage(stats::DamageEvent {
                    round,
                    attacker_id,
                    attacker_team,
                    victim_id,
                    victim_team,
                    damage,
                }));
            }
            "round_end" => events.push(stats::MatchEvent::RoundEnd(stats::RoundEndEvent { round })),
            _ => {}
        }
    }

    events
}

/// Ticks to read positions at. A demo may skip ticks, hence the few spare ones
/// after each.
fn sampled_ticks(timeline: &Timeline) -> Vec<i32> {
    const SPARE_TICKS: i32 = 3;
    let mut ticks = Vec::new();
    for round in &timeline.rounds {
        for sample in (round.live_tick..=round.end_tick).step_by(spatial::SAMPLE_INTERVAL_TICKS as usize) {
            ticks.extend(sample..=(sample + SPARE_TICKS).min(round.end_tick));
        }
    }
    ticks
}

/// Sampled ticks, and those just before each death: what a player carries is
/// gone once they are dead.
fn wanted_ticks(timeline: &Timeline, game_events: &[GameEvent]) -> Vec<i32> {
    let mut ticks = sampled_ticks(timeline);
    for event in game_events.iter().filter(|event| event.name == "player_death") {
        ticks.extend([event.tick - 2, event.tick - 1]);
    }
    ticks.sort_unstable();
    ticks.dedup();
    ticks
}

fn extract_positions(output: &DemoOutput, timeline: &Timeline) -> Vec<spatial::PositionEvent> {
    let prop_infos = &output.prop_controller.prop_infos;
    let team_num_id = match find_prop_id(prop_infos, "team_num") {
        Some(id) => id,
        None => return vec![],
    };
    let callout_id = find_prop_id(prop_infos, LAST_PLACE_NAME);
    let equipment_id = find_prop_id(prop_infos, EQUIPMENT_VALUE);
    let money_id = find_prop_id(prop_infos, MONEY);
    let inventory_id = find_prop_id(prop_infos, INVENTORY);

    let mut positions = Vec::new();

    for (steamid, columns) in &output.df_per_player {
        let tick_column = columns.get(&TICK_ID);
        let x_column = columns.get(&PLAYER_X_ID);
        let y_column = columns.get(&PLAYER_Y_ID);
        let z_column = columns.get(&PLAYER_Z_ID);
        let team_column = columns.get(&team_num_id);
        let alive_column = columns.get(&IS_ALIVE_ID);
        let callout_column = callout_id.and_then(|id| columns.get(&id));
        let equipment_column = equipment_id.and_then(|id| columns.get(&id));
        let money_column = money_id.and_then(|id| columns.get(&id));
        let inventory_column = inventory_id.and_then(|id| columns.get(&id));

        let row_count = tick_column.and_then(|column| column.data.as_ref()).map(varvec_len).unwrap_or(0);

        for index in 0..row_count {
            if column_bool(alive_column, index) != Some(true) {
                continue;
            }
            let tick = match column_i64(tick_column, index) {
                Some(value) => value as i32,
                None => continue,
            };
            let x = match column_f64(x_column, index) {
                Some(value) => value,
                None => continue,
            };
            let y = match column_f64(y_column, index) {
                Some(value) => value,
                None => continue,
            };
            let z = match column_f64(z_column, index) {
                Some(value) => value,
                None => continue,
            };
            let team_num = match column_i64(team_column, index) {
                Some(value) => value,
                None => continue,
            };

            let team = match team_num {
                TEAM_NUM_TERRORIST => spatial::Team::Attack,
                TEAM_NUM_CT => spatial::Team::Defense,
                _ => continue,
            };

            let round = match timeline.round_at(tick) {
                Some(round) => round,
                None => continue,
            };

            positions.push(spatial::PositionEvent {
                round: round.number,
                live_tick: round.live_tick as i64,
                tick: tick as i64,
                team,
                player_id: *steamid,
                position: spatial::Vec3 { x, y, z },
                callout: column_string(callout_column, index).filter(|callout| !callout.is_empty()),
                equipment_value: column_i64(equipment_column, index).unwrap_or(0),
                money: column_i64(money_column, index).unwrap_or(0),
                inventory: column_strings(inventory_column, index),
            });
        }
    }

    positions
}

/// Living players at every tick read for the replay and the grenades.
fn extract_samples(output: &DemoOutput) -> Vec<Sample> {
    let id_of = |name| find_prop_id(&output.prop_controller.prop_infos, name);
    let (team_id, health_id, pitch_id, yaw_id) = (id_of("team_num"), id_of(HEALTH), id_of(PITCH), id_of(YAW));
    let (airborne_id, duck_id) = (id_of(AIRBORNE), id_of(DUCK_AMOUNT));
    let (weapon_id, blind_id, seen_by_id) = (id_of(ACTIVE_WEAPON), id_of(BLIND_SECONDS), id_of(SEEN_BY));
    let mut samples = Vec::new();
    for (steamid, columns) in &output.df_per_player {
        let column = |id: Option<u32>| id.and_then(|id| columns.get(&id));
        let ticks = columns.get(&TICK_ID);
        let row_count = ticks.and_then(|column| column.data.as_ref()).map(varvec_len).unwrap_or(0);
        for index in 0..row_count {
            let sample = (|| {
                Some(Sample {
                    tick: column_i64(ticks, index)? as i32,
                    player_id: *steamid,
                    team: match column_i64(column(team_id), index)? {
                        TEAM_NUM_TERRORIST => Team::Attack,
                        TEAM_NUM_CT => Team::Defense,
                        _ => return None,
                    },
                    position: spatial::Vec3 {
                        x: column_f64(columns.get(&PLAYER_X_ID), index)?,
                        y: column_f64(columns.get(&PLAYER_Y_ID), index)?,
                        z: column_f64(columns.get(&PLAYER_Z_ID), index)?,
                    },
                    pitch: column_f64(column(pitch_id), index).unwrap_or(0.0),
                    yaw: column_f64(column(yaw_id), index).unwrap_or(0.0),
                    airborne: column_bool(column(airborne_id), index).unwrap_or(false),
                    crouched: column_f64(column(duck_id), index).is_some_and(|amount| amount > 0.5),
                    health: column_i64(column(health_id), index).unwrap_or(0),
                    weapon: column_string(column(weapon_id), index),
                    blind_seconds: column_f64(column(blind_id), index).unwrap_or(0.0),
                    seen_by: column_ids(column(seen_by_id), index),
                })
            })();
            if column_bool(columns.get(&IS_ALIVE_ID), index) == Some(true) {
                samples.extend(sample);
            }
        }
    }
    samples
}

fn extract_projectiles(output: &DemoOutput) -> Vec<ProjectileSample> {
    let column = |id: u32| output.df.get(&id);
    let row_count = column(TICK_ID).and_then(|column| column.data.as_ref()).map(varvec_len).unwrap_or(0);
    (0..row_count)
        .filter_map(|index| {
            Some(ProjectileSample {
                tick: column_i64(column(TICK_ID), index)? as i32,
                entity_id: column_i64(column(ENTITY_ID_ID), index)?,
                kind: match column_string(column(GRENADE_TYPE_ID), index)?.as_str() {
                    "CSmokeGrenadeProjectile" => GrenadeKind::Smoke,
                    "CFlashbangProjectile" => GrenadeKind::Flash,
                    "CHEGrenadeProjectile" => GrenadeKind::He,
                    "CMolotovProjectile" => GrenadeKind::Molotov,
                    _ => return None,
                },
                thrower_id: column_i64(column(STEAMID_ID), index)? as u64,
                position: spatial::Vec3 {
                    x: column_f64(column(GRENADE_X), index)?,
                    y: column_f64(column(GRENADE_Y), index)?,
                    z: column_f64(column(GRENADE_Z), index)?,
                },
            })
        })
        .collect()
}

fn find_prop_id(prop_infos: &[PropInfo], friendly_name: &str) -> Option<u32> {
    prop_infos.iter().find(|prop| prop.prop_friendly_name == friendly_name).map(|prop| prop.id)
}

fn varvec_len(data: &VarVec) -> usize {
    match data {
        VarVec::Bool(v) => v.len(),
        VarVec::I32(v) => v.len(),
        VarVec::U32(v) => v.len(),
        VarVec::U64(v) => v.len(),
        VarVec::F32(v) => v.len(),
        VarVec::String(v) => v.len(),
        VarVec::StringVec(v) => v.len(),
        VarVec::U32Vec(v) => v.len(),
        VarVec::U64Vec(v) => v.len(),
        VarVec::XYVec(v) => v.len(),
        VarVec::XYZVec(v) => v.len(),
        VarVec::Stickers(v) => v.len(),
        VarVec::InputHistory(v) => v.len(),
        VarVec::UserCmdSubtickMoves(v) => v.len(),
    }
}

fn column_i64(column: Option<&PropColumn>, index: usize) -> Option<i64> {
    let data = column?.data.as_ref()?;
    match data {
        VarVec::I32(v) => v.get(index).copied().flatten().map(|value| value as i64),
        VarVec::U32(v) => v.get(index).copied().flatten().map(|value| value as i64),
        VarVec::U64(v) => v.get(index).copied().flatten().map(|value| value as i64),
        _ => None,
    }
}

fn column_f64(column: Option<&PropColumn>, index: usize) -> Option<f64> {
    let data = column?.data.as_ref()?;
    match data {
        VarVec::F32(v) => v.get(index).copied().flatten().map(|value| value as f64),
        VarVec::I32(v) => v.get(index).copied().flatten().map(|value| value as f64),
        _ => None,
    }
}

fn column_bool(column: Option<&PropColumn>, index: usize) -> Option<bool> {
    match column?.data.as_ref()? {
        VarVec::Bool(v) => v.get(index).copied().flatten(),
        _ => None,
    }
}

fn column_string(column: Option<&PropColumn>, index: usize) -> Option<String> {
    match column?.data.as_ref()? {
        VarVec::String(v) => v.get(index).cloned().flatten(),
        _ => None,
    }
}

fn column_strings(column: Option<&PropColumn>, index: usize) -> Vec<String> {
    match column.and_then(|column| column.data.as_ref()) {
        Some(VarVec::StringVec(v)) => v.get(index).cloned().unwrap_or_default(),
        _ => vec![],
    }
}

fn column_ids(column: Option<&PropColumn>, index: usize) -> Vec<u64> {
    match column.and_then(|column| column.data.as_ref()) {
        Some(VarVec::U64Vec(v)) => v.get(index).cloned().unwrap_or_default(),
        _ => vec![],
    }
}

fn field(fields: &[EventField], name: &str) -> Option<Variant> {
    fields.iter().find(|f| f.name == name).and_then(|f| f.data.clone())
}

pub(crate) fn field_string(fields: &[EventField], name: &str) -> Option<String> {
    match field(fields, name)? {
        Variant::String(s) => Some(s),
        _ => None,
    }
}

pub(crate) fn field_bool(fields: &[EventField], name: &str) -> Option<bool> {
    match field(fields, name)? {
        Variant::Bool(b) => Some(b),
        _ => None,
    }
}

pub(crate) fn field_team(fields: &[EventField], name: &str) -> Option<Team> {
    match field_i64(fields, name)? {
        TEAM_NUM_TERRORIST => Some(Team::Attack),
        TEAM_NUM_CT => Some(Team::Defense),
        _ => None,
    }
}

pub(crate) fn field_u64(fields: &[EventField], name: &str) -> Option<u64> {
    match field(fields, name)? {
        Variant::I32(n) => Some(n as u64),
        Variant::U32(n) => Some(n as u64),
        Variant::U64(n) => Some(n),
        Variant::String(s) => s.parse::<u64>().ok(),
        _ => None,
    }
}

pub(crate) fn field_f64(fields: &[EventField], name: &str) -> Option<f64> {
    match field(fields, name)? {
        Variant::F32(n) => Some(n as f64),
        _ => None,
    }
}

pub(crate) fn field_i64(fields: &[EventField], name: &str) -> Option<i64> {
    match field(fields, name)? {
        Variant::I32(n) => Some(n as i64),
        Variant::U32(n) => Some(n as i64),
        Variant::U64(n) => Some(n as i64),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rounds::Round;
    use demoparser2::second_pass::collect_data::PropType;

    fn game_event(name: &str, tick: i32, fields: Vec<EventField>) -> GameEvent {
        GameEvent { name: name.to_string(), fields, tick }
    }

    fn field_entry(name: &str, data: Variant) -> EventField {
        EventField { name: name.to_string(), data: Some(data) }
    }

    /// Rounds starting at the given ticks, the last one never closed.
    fn timeline(starts: &[i32]) -> Timeline {
        let rounds = starts
            .iter()
            .enumerate()
            .map(|(index, &start_tick)| {
                let last_tick = starts.get(index + 1).map_or(i32::MAX, |next| next - 1);
                Round { number: index as u32 + 1, start_tick, live_tick: start_tick, end_tick: last_tick, last_tick }
            })
            .collect();
        Timeline { rounds }
    }

    #[test]
    fn extract_final_score_reads_last_round_end() {
        let events = vec![
            game_event(
                "round_end",
                100,
                vec![
                    field_entry("t_team_rounds_total", Variant::U32(3)),
                    field_entry("ct_team_rounds_total", Variant::U32(1)),
                    field_entry("winner", Variant::String("TERRORIST".to_string())),
                ],
            ),
            game_event(
                "round_end",
                200,
                vec![
                    field_entry("t_team_rounds_total", Variant::U32(3)),
                    field_entry("ct_team_rounds_total", Variant::U32(2)),
                    field_entry("winner", Variant::String("CT".to_string())),
                ],
            ),
        ];

        let score = extract_final_score(&events);
        assert_eq!(score.team_t_score, 3);
        assert_eq!(score.team_ct_score, 2);
        assert_eq!(score.winner, Some("CT".to_string()));
    }

    #[test]
    fn extract_final_score_defaults_when_no_round_end() {
        let score = extract_final_score(&[]);
        assert_eq!(score.team_t_score, 0);
        assert_eq!(score.team_ct_score, 0);
        assert_eq!(score.winner, None);
    }

    #[test]
    fn extract_match_events_builds_kill_with_round_and_teams() {
        let timeline = timeline(&[0]);
        let events = vec![game_event(
            "player_death",
            64,
            vec![
                field_entry("attacker_steamid", Variant::U64(111)),
                field_entry("attacker_team_num", Variant::I32(2)),
                field_entry("user_steamid", Variant::U64(222)),
                field_entry("user_team_num", Variant::I32(3)),
                field_entry("assister_steamid", Variant::U64(333)),
            ],
        )];

        let match_events = extract_match_events(&events, &timeline);
        assert_eq!(match_events.len(), 1);

        match &match_events[0] {
            stats::MatchEvent::Kill(kill) => {
                assert_eq!(kill.round, 1);
                assert_eq!(kill.attacker_id, Some(111));
                assert_eq!(kill.attacker_team, Some(2));
                assert_eq!(kill.victim_id, 222);
                assert_eq!(kill.victim_team, Some(3));
                assert_eq!(kill.assister_id, Some(333));
            }
            _ => panic!("expected a kill event"),
        }
    }

    #[test]
    fn extract_match_events_builds_kill_when_steamids_are_encoded_as_strings() {
        let timeline = timeline(&[0]);
        let events = vec![game_event(
            "player_death",
            64,
            vec![
                field_entry("attacker_steamid", Variant::String("111".to_string())),
                field_entry("attacker_team_num", Variant::U32(2)),
                field_entry("user_steamid", Variant::String("76561198158653120".to_string())),
                field_entry("user_team_num", Variant::U32(3)),
                field_entry("assister_steamid", Variant::String("333".to_string())),
            ],
        )];

        let match_events = extract_match_events(&events, &timeline);
        assert_eq!(match_events.len(), 1);

        match &match_events[0] {
            stats::MatchEvent::Kill(kill) => {
                assert_eq!(kill.attacker_id, Some(111));
                assert_eq!(kill.victim_id, 76561198158653120);
                assert_eq!(kill.assister_id, Some(333));
            }
            _ => panic!("expected a kill event"),
        }
    }

    #[test]
    fn extract_match_events_keeps_kill_missing_victim_team() {
        let events = vec![game_event(
            "player_death",
            64,
            vec![field_entry("user_steamid", Variant::U64(222))],
        )];

        let match_events = extract_match_events(&events, &timeline(&[0]));
        assert_eq!(match_events.len(), 1);
        match &match_events[0] {
            stats::MatchEvent::Kill(kill) => {
                assert_eq!(kill.victim_id, 222);
                assert_eq!(kill.victim_team, None);
                assert_eq!(kill.attacker_id, None);
            }
            _ => panic!("expected a kill event"),
        }
    }

    #[test]
    fn extract_match_events_skips_kill_missing_victim_id() {
        let events = vec![game_event("player_death", 64, vec![])];

        assert_eq!(extract_match_events(&events, &timeline(&[0])).len(), 0);
    }

    #[test]
    fn extract_match_events_builds_damage_and_clamps_missing_amount() {
        let timeline = timeline(&[0]);
        let events = vec![game_event(
            "player_hurt",
            64,
            vec![
                field_entry("attacker_steamid", Variant::U64(111)),
                field_entry("attacker_team_num", Variant::I32(2)),
                field_entry("user_steamid", Variant::U64(222)),
                field_entry("user_team_num", Variant::I32(3)),
                field_entry("dmg_health", Variant::I32(27)),
            ],
        )];

        let match_events = extract_match_events(&events, &timeline);
        match &match_events[0] {
            stats::MatchEvent::Damage(damage) => {
                assert_eq!(damage.round, 1);
                assert_eq!(damage.attacker_id, 111);
                assert_eq!(damage.attacker_team, Some(2));
                assert_eq!(damage.victim_id, 222);
                assert_eq!(damage.victim_team, Some(3));
                assert_eq!(damage.damage, 27);
            }
            _ => panic!("expected a damage event"),
        }
    }

    #[test]
    fn extract_match_events_are_ordered_by_tick() {
        let kill = |tick, victim| game_event("player_death", tick, vec![field_entry("user_steamid", Variant::U64(victim))]);
        let match_events = extract_match_events(&[kill(200, 2), kill(100, 1)], &timeline(&[0]));

        let victims: Vec<u64> = match_events
            .iter()
            .filter_map(|event| match event {
                stats::MatchEvent::Kill(kill) => Some(kill.victim_id),
                _ => None,
            })
            .collect();
        assert_eq!(victims, vec![1, 2]);
    }

    #[test]
    fn extract_match_events_builds_round_end() {
        let timeline = timeline(&[0, 1000]);
        let events = vec![game_event("round_end", 1500, vec![])];

        let match_events = extract_match_events(&events, &timeline);
        match &match_events[0] {
            stats::MatchEvent::RoundEnd(round_end) => assert_eq!(round_end.round, 2),
            _ => panic!("expected a round end event"),
        }
    }

    #[test]
    fn extract_match_events_skips_what_happens_outside_a_round() {
        let kill = |tick| game_event("player_death", tick, vec![field_entry("user_steamid", Variant::U64(1))]);

        let match_events = extract_match_events(&[kill(50), kill(150)], &timeline(&[100]));
        assert_eq!(match_events.len(), 1);
        assert!(matches!(&match_events[0], stats::MatchEvent::Kill(kill) if kill.tick == 150));
    }

    #[test]
    fn sampled_ticks_stay_within_live_rounds() {
        let round = Round { number: 1, start_tick: 0, live_tick: 1000, end_tick: 1130, last_tick: 1500 };

        let ticks = sampled_ticks(&Timeline { rounds: vec![round] });
        assert_eq!(ticks, vec![1000, 1001, 1002, 1003, 1128, 1129, 1130]);
    }

    fn prop_info(id: u32, friendly_name: &str) -> PropInfo {
        PropInfo {
            id,
            prop_type: PropType::Player,
            prop_name: friendly_name.to_string(),
            prop_friendly_name: friendly_name.to_string(),
            is_player_prop: true,
        }
    }

    #[test]
    fn find_prop_id_matches_by_friendly_name() {
        let prop_infos = vec![prop_info(10, "team_num"), prop_info(11, "health")];
        assert_eq!(find_prop_id(&prop_infos, "team_num"), Some(10));
        assert_eq!(find_prop_id(&prop_infos, "missing"), None);
    }

    #[test]
    fn varvec_len_reports_the_right_length() {
        assert_eq!(varvec_len(&VarVec::I32(vec![Some(1), Some(2), None])), 3);
        assert_eq!(varvec_len(&VarVec::F32(vec![Some(1.0)])), 1);
    }

    #[test]
    fn column_i64_reads_supported_variants_and_skips_missing() {
        let column = PropColumn { data: Some(VarVec::I32(vec![Some(2), None, Some(3)])), num_nones: 1 };
        assert_eq!(column_i64(Some(&column), 0), Some(2));
        assert_eq!(column_i64(Some(&column), 1), None);
        assert_eq!(column_i64(Some(&column), 2), Some(3));
        assert_eq!(column_i64(None, 0), None);
    }

    #[test]
    fn column_bool_and_string_read_their_own_type_only() {
        let alive = PropColumn { data: Some(VarVec::Bool(vec![Some(true), None])), num_nones: 0 };
        assert_eq!(column_bool(Some(&alive), 0), Some(true));
        assert_eq!(column_bool(Some(&alive), 1), None);
        assert_eq!(column_string(Some(&alive), 0), None);

        let callout = PropColumn { data: Some(VarVec::String(vec![Some("LongA".to_string())])), num_nones: 0 };
        assert_eq!(column_string(Some(&callout), 0), Some("LongA".to_string()));
        assert_eq!(column_bool(Some(&callout), 0), None);
    }

    #[test]
    fn column_f64_reads_f32_and_i32_variants() {
        let float_column = PropColumn { data: Some(VarVec::F32(vec![Some(1.5)])), num_nones: 0 };
        assert_eq!(column_f64(Some(&float_column), 0), Some(1.5));

        let int_column = PropColumn { data: Some(VarVec::I32(vec![Some(4)])), num_nones: 0 };
        assert_eq!(column_f64(Some(&int_column), 0), Some(4.0));

        let string_column = PropColumn { data: Some(VarVec::String(vec![Some("a".to_string())])), num_nones: 0 };
        assert_eq!(column_f64(Some(&string_column), 0), None);
    }
}
