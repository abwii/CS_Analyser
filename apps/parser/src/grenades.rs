//! Grenades thrown during a match: from where, to where, and what they did.

use std::collections::{HashMap, VecDeque};

use demoparser2::second_pass::game_events::GameEvent;

use crate::demo::{field_f64, field_i64, field_string, field_team, field_u64, LAST_PLACE_NAME};
use crate::replay::{ProjectileSample, Sample};
use crate::rounds::{Round, Timeline};
use crate::spatial::{PositionEvent, Team, Vec3, TICK_RATE};
use crate::stats::PlayerId;
use crate::throws::{self, Throw};

/// Events to request from the demo, on top of `player_hurt` and `player_death`.
pub const GRENADE_EVENTS: [&str; 7] = [
    "weapon_fire",
    "smokegrenade_detonate",
    "flashbang_detonate",
    "hegrenade_detonate",
    "inferno_startburn",
    "smokegrenade_expired",
    "inferno_expire",
];

/// The slowest smokes bounce for about 12 seconds before they pop. A throw
/// older than that never landed, like a molotov that burns out in the air.
const MAX_FLIGHT_TICKS: i32 = 15 * TICK_RATE;

const MAX_BURN_TICKS: i32 = 8 * TICK_RATE;

/// Beyond this distance, in game units, the closest known position says little
/// about where a grenade landed.
const MAX_CALLOUT_DISTANCE: f64 = 500.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GrenadeKind {
    Smoke,
    Flash,
    He,
    /// Incendiary grenades included.
    Molotov,
}

/// Ticks at which `extract_grenades` needs the state of the players: around each
/// flash that goes off.
pub fn wanted_ticks(game_events: &[GameEvent]) -> impl Iterator<Item = i32> + '_ {
    game_events.iter().filter(|event| event.name == "flashbang_detonate").flat_map(|event| [event.tick - 1, event.tick])
}

/// Where and when a grenade was thrown, or landed.
#[derive(Debug, Clone, PartialEq)]
pub struct Spot {
    /// Seconds since the end of the freeze time.
    pub seconds: f64,
    pub position: Vec3,
    pub callout: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Blind {
    pub player_id: PlayerId,
    pub seconds: f64,
    pub enemy: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Grenade {
    pub round: u32,
    pub kind: GrenadeKind,
    pub thrower_id: PlayerId,
    pub team: Team,
    /// None when it fell from the hand of a dying player.
    pub thrown: Option<Spot>,
    pub throw: Option<Throw>,
    /// None when it never went off.
    pub landed: Option<Spot>,
    /// When the smoke or the fire was gone, in seconds like the rest.
    pub expired_seconds: Option<f64>,
    /// Health taken from enemies.
    pub damage: i64,
    pub blinds: Vec<Blind>,
}

/// A grenade being put together, with the ticks used to match events.
struct Tracked {
    grenade: Grenade,
    thrown_tick: Option<i32>,
    landed_tick: Option<i32>,
    entity_id: Option<i64>,
}

pub fn extract_grenades(
    timeline: &Timeline,
    game_events: &[GameEvent],
    positions: &[PositionEvent],
    samples: &[Sample],
    projectiles: &[ProjectileSample],
) -> Vec<Grenade> {
    let throws = throws::Sources::new(samples, projectiles);
    let mut events: Vec<&GameEvent> = game_events.iter().collect();
    events.sort_by_key(|event| event.tick);

    let mut tracked: Vec<Tracked> = Vec::new();
    // Grenades of a kind all take the same time to go off, or close to it, so a
    // player's first one to land is the first one they threw.
    let mut in_flight: HashMap<(PlayerId, GrenadeKind), VecDeque<usize>> = HashMap::new();
    for event in &events {
        let (kind, is_throw) = match grenade_event(event) {
            Some(found) => found,
            None => continue,
        };
        let (round, thrower_id, team) = match (
            timeline.round_at(event.tick),
            field_u64(&event.fields, "user_steamid"),
            field_team(&event.fields, "user_team_num"),
        ) {
            (Some(round), Some(thrower_id), Some(team)) => (round, thrower_id, team),
            _ => continue,
        };
        // Players empty their pockets once a round is over.
        if is_throw && event.tick > round.end_tick {
            continue;
        }
        let queue = in_flight.entry((thrower_id, kind)).or_default();
        let empty = Grenade { round: round.number, kind, thrower_id, team, thrown: None, throw: None, landed: None, expired_seconds: None, damage: 0, blinds: vec![] };

        if is_throw {
            let mut spot = match spot(event, round, ["user_X", "user_Y", "user_Z"]) {
                Some(spot) => spot,
                None => continue,
            };
            spot.callout = field_string(&event.fields, &format!("user_{LAST_PLACE_NAME}")).filter(|name| !name.is_empty());
            queue.push_back(tracked.len());
            let throw = throws.describe(thrower_id, kind, event.tick);
            let grenade = Grenade { thrown: Some(spot), throw, ..empty };
            tracked.push(Tracked { grenade, thrown_tick: Some(event.tick), landed_tick: None, entity_id: None });
            continue;
        }

        let mut spot = match spot(event, round, ["x", "y", "z"]) {
            Some(spot) => spot,
            None => continue,
        };
        spot.callout = closest_callout(&spot.position, positions);
        while queue.front().is_some_and(|&index| tracked[index].thrown_tick.is_some_and(|t| event.tick - t > MAX_FLIGHT_TICKS)) {
            queue.pop_front();
        }
        let index = match queue.pop_front() {
            Some(index) => index,
            None if event.tick > round.end_tick => continue,
            None => {
                tracked.push(Tracked { grenade: empty, thrown_tick: None, landed_tick: None, entity_id: None });
                tracked.len() - 1
            }
        };
        let landed = &mut tracked[index];
        // A grenade can go off once the next round has started: its time still
        // counts from the round it was thrown in.
        if let (Some(thrown), Some(thrown_tick)) = (&landed.grenade.thrown, landed.thrown_tick) {
            spot.seconds = thrown.seconds + (event.tick - thrown_tick) as f64 / TICK_RATE as f64;
        }
        landed.grenade.landed = Some(spot);
        landed.landed_tick = Some(event.tick);
        landed.entity_id = field_i64(&event.fields, "entityid");
    }

    add_expiries(&mut tracked, &events);
    add_blinds(&mut tracked, samples);
    add_damage(&mut tracked, &events, timeline);
    tracked.into_iter().map(|tracked| tracked.grenade).collect()
}

/// The kind of grenade an event is about, and whether it is the throw.
fn grenade_event(event: &GameEvent) -> Option<(GrenadeKind, bool)> {
    match event.name.as_str() {
        "smokegrenade_detonate" => Some((GrenadeKind::Smoke, false)),
        "flashbang_detonate" => Some((GrenadeKind::Flash, false)),
        "hegrenade_detonate" => Some((GrenadeKind::He, false)),
        "inferno_startburn" => Some((GrenadeKind::Molotov, false)),
        _ => thrown_kind(event).map(|kind| (kind, true)),
    }
}

/// The kind of grenade a shot throws, if it is one.
pub fn thrown_kind(event: &GameEvent) -> Option<GrenadeKind> {
    if event.name != "weapon_fire" {
        return None;
    }
    match field_string(&event.fields, "weapon")?.as_str() {
        "weapon_smokegrenade" => Some(GrenadeKind::Smoke),
        "weapon_flashbang" => Some(GrenadeKind::Flash),
        "weapon_hegrenade" => Some(GrenadeKind::He),
        "weapon_molotov" | "weapon_incgrenade" => Some(GrenadeKind::Molotov),
        _ => None,
    }
}

fn spot(event: &GameEvent, round: &Round, [x, y, z]: [&str; 3]) -> Option<Spot> {
    Some(Spot {
        seconds: round.seconds_at(event.tick),
        position: Vec3 {
            x: field_f64(&event.fields, x)?,
            y: field_f64(&event.fields, y)?,
            z: field_f64(&event.fields, z)?,
        },
        callout: None,
    })
}

fn squared_distance(a: &Vec3, b: &Vec3) -> f64 {
    (a.x - b.x).powi(2) + (a.y - b.y).powi(2) + (a.z - b.z).powi(2)
}

/// The game only names the area a player stands in. The players of the demo
/// have been about everywhere, so the closest of them names the spot.
fn closest_callout(spot: &Vec3, positions: &[PositionEvent]) -> Option<String> {
    positions
        .iter()
        .filter(|p| p.callout.is_some())
        .map(|p| (squared_distance(&p.position, spot), p))
        .filter(|(distance, _)| *distance <= MAX_CALLOUT_DISTANCE.powi(2))
        .min_by(|(a, _), (b, _)| a.total_cmp(b))
        .and_then(|(_, p)| p.callout.clone())
}

fn add_expiries(tracked: &mut [Tracked], events: &[&GameEvent]) {
    for event in events {
        let kind = match event.name.as_str() {
            "smokegrenade_expired" => GrenadeKind::Smoke,
            "inferno_expire" => GrenadeKind::Molotov,
            _ => continue,
        };
        let entity_id = field_i64(&event.fields, "entityid");
        // The game reuses the identifier of a grenade once it is gone.
        let source = tracked.iter_mut().filter(|t| t.grenade.kind == kind && t.entity_id == entity_id).rev();
        let source = source.into_iter().find(|t| t.landed_tick.is_some_and(|landed| landed <= event.tick));
        if let Some(Tracked { grenade, landed_tick: Some(landed_tick), .. }) = source {
            let lasted = (event.tick - *landed_tick) as f64 / TICK_RATE as f64;
            let landed = grenade.landed.as_ref().map(|landed| landed.seconds);
            grenade.expired_seconds = grenade.expired_seconds.or(landed.map(|landed| landed + lasted));
        }
    }
}

/// Some servers stop recording the `player_blind` event during a match, so this
/// reads the state of the players: how long they are blind for changes at the
/// very tick a flash goes off.
fn add_blinds(tracked: &mut [Tracked], samples: &[Sample]) {
    let mut flashes: HashMap<i32, Vec<usize>> = HashMap::new();
    for (index, flash) in tracked.iter().enumerate().filter(|(_, t)| t.grenade.kind == GrenadeKind::Flash) {
        if let Some(tick) = flash.landed_tick {
            flashes.entry(tick).or_default().push(index);
        }
    }
    let states: HashMap<(PlayerId, i32), f64> = samples.iter().map(|s| ((s.player_id, s.tick), s.blind_seconds)).collect();
    for sample in samples {
        let before = states.get(&(sample.player_id, sample.tick - 1)).copied();
        if sample.blind_seconds <= 0.0 || before.is_none_or(|before| before == sample.blind_seconds) {
            continue;
        }
        let distance = |&&index: &&usize| {
            let landed = tracked[index].grenade.landed.as_ref();
            landed.map_or(f64::MAX, |landed| squared_distance(&landed.position, &sample.position))
        };
        let closest = flashes.get(&sample.tick).and_then(|same_tick| {
            same_tick.iter().min_by(|a, b| distance(a).total_cmp(&distance(b))).copied()
        });
        if let Some(index) = closest {
            let flash = &mut tracked[index].grenade;
            flash.blinds.push(Blind { player_id: sample.player_id, seconds: sample.blind_seconds, enemy: sample.team != flash.team });
        }
    }
}

fn add_damage(tracked: &mut [Tracked], events: &[&GameEvent], timeline: &Timeline) {
    let mut health: HashMap<(u32, PlayerId), i64> = HashMap::new();
    for event in events.iter().filter(|event| event.name == "player_hurt") {
        let fields = &event.fields;
        let (round, victim_id, left) =
            match (timeline.round_at(event.tick), field_u64(fields, "user_steamid"), field_i64(fields, "health")) {
                (Some(round), Some(victim_id), Some(left)) => (round.number, victim_id, left),
                _ => continue,
            };
        // The event gives the raw damage, which may exceed the health left.
        let before = health.insert((round, victim_id), left).unwrap_or(100);

        let kind = match field_string(fields, "weapon").as_deref() {
            Some("hegrenade") => GrenadeKind::He,
            Some("inferno") | Some("molotov") => GrenadeKind::Molotov,
            _ => continue,
        };
        let thrower_id = field_u64(fields, "attacker_steamid");
        let victim_team = field_team(fields, "user_team_num");
        let effect_ticks = if kind == GrenadeKind::He { 1 } else { MAX_BURN_TICKS };
        let source = tracked.iter_mut().rev().find(|t| {
            t.grenade.kind == kind
                && Some(t.grenade.thrower_id) == thrower_id
                && t.landed_tick.is_some_and(|landed| (-1..=effect_ticks).contains(&(event.tick - landed)))
        });
        if let Some(source) = source.filter(|t| victim_team.is_some_and(|team| team != t.grenade.team)) {
            source.grenade.damage += before - left;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use demoparser2::second_pass::game_events::EventField;
    use demoparser2::second_pass::variants::Variant;

    const THROWER: PlayerId = 1;
    const ENEMY: PlayerId = 11;

    fn timeline() -> Timeline {
        let round = |number, start_tick| Round {
            number,
            start_tick,
            live_tick: start_tick,
            end_tick: start_tick + 6400,
            last_tick: start_tick + 9999,
        };
        Timeline { rounds: vec![round(1, 0), round(2, 10_000)] }
    }

    fn event(name: &str, tick: i32, fields: Vec<(&str, Variant)>) -> GameEvent {
        let fields =
            fields.into_iter().map(|(name, data)| EventField { name: name.to_string(), data: Some(data) }).collect();
        GameEvent { name: name.to_string(), fields, tick }
    }

    fn throw(tick: i32, weapon: &str, x: f32) -> GameEvent {
        event(
            "weapon_fire",
            tick,
            vec![
                ("weapon", Variant::String(weapon.to_string())),
                ("user_steamid", Variant::U64(THROWER)),
                ("user_team_num", Variant::U32(2)),
                ("user_X", Variant::F32(x)),
                ("user_Y", Variant::F32(0.0)),
                ("user_Z", Variant::F32(0.0)),
                ("user_last_place_name", Variant::String("TSpawn".to_string())),
            ],
        )
    }

    fn landing(name: &str, tick: i32, x: f32) -> GameEvent {
        event(
            name,
            tick,
            vec![
                ("entityid", Variant::I32(tick)),
                ("user_steamid", Variant::U64(THROWER)),
                ("user_team_num", Variant::U32(2)),
                ("x", Variant::F32(x)),
                ("y", Variant::F32(0.0)),
                ("z", Variant::F32(0.0)),
            ],
        )
    }

    fn hurt(tick: i32, weapon: &str, victim: PlayerId, victim_team: u32, health_left: i32) -> GameEvent {
        event(
            "player_hurt",
            tick,
            vec![
                ("weapon", Variant::String(weapon.to_string())),
                ("attacker_steamid", Variant::U64(THROWER)),
                ("user_steamid", Variant::U64(victim)),
                ("user_team_num", Variant::U32(victim_team)),
                ("health", Variant::I32(health_left)),
            ],
        )
    }

    fn seen_at(x: f64, callout: &str) -> PositionEvent {
        PositionEvent {
            round: 1,
            live_tick: 0,
            tick: 0,
            team: Team::Attack,
            player_id: THROWER,
            position: Vec3 { x, y: 0.0, z: 0.0 },
            callout: Some(callout.to_string()),
            equipment_value: 0,
            money: 0,
            inventory: vec![],
        }
    }

    #[test]
    fn a_throw_is_matched_with_its_landing() {
        let events = [
            throw(640, "weapon_smokegrenade", 10.0),
            throw(704, "weapon_smokegrenade", 20.0),
            throw(710, "weapon_incgrenade", 30.0),
            landing("smokegrenade_detonate", 768, 1000.0),
            landing("smokegrenade_detonate", 832, 5000.0),
        ];
        let positions = [seen_at(0.0, "TSpawn"), seen_at(1100.0, "Middle")];

        let grenades = extract_grenades(&timeline(), &events, &positions, &[], &[]);

        assert_eq!(grenades.len(), 3);
        let (first, second, molotov) = (&grenades[0], &grenades[1], &grenades[2]);
        let thrown = first.thrown.as_ref().unwrap();
        assert_eq!((thrown.seconds, thrown.position.x, thrown.callout.as_deref()), (10.0, 10.0, Some("TSpawn")));
        let landed = first.landed.as_ref().unwrap();
        assert_eq!((landed.seconds, landed.position.x, landed.callout.as_deref()), (12.0, 1000.0, Some("Middle")));
        // Nobody has ever been near the second one.
        assert_eq!(second.landed.as_ref().unwrap().callout, None);
        assert_eq!((molotov.kind, molotov.landed.as_ref()), (GrenadeKind::Molotov, None));
    }

    #[test]
    fn a_throw_that_never_landed_does_not_shift_the_next_ones() {
        let events = [
            throw(100, "weapon_molotov", 1.0),
            throw(5000, "weapon_molotov", 2.0),
            landing("inferno_startburn", 5090, 3.0),
        ];

        let grenades = extract_grenades(&timeline(), &events, &[], &[], &[]);

        assert_eq!(grenades.len(), 2);
        assert_eq!(grenades[0].landed, None);
        assert!(grenades[1].landed.is_some());
    }

    #[test]
    fn a_grenade_dropped_by_a_dying_player_has_no_throw() {
        let grenades = extract_grenades(&timeline(), &[landing("hegrenade_detonate", 640, 3.0)], &[], &[], &[]);
        assert_eq!(grenades.len(), 1);
        assert_eq!(grenades[0].thrown, None);
    }

    #[test]
    fn grenades_thrown_once_the_round_is_over_are_ignored() {
        let events = [
            throw(6000, "weapon_smokegrenade", 1.0),
            throw(6500, "weapon_flashbang", 2.0),
            landing("flashbang_detonate", 6610, 2.0),
            landing("smokegrenade_detonate", 6000 + 640, 1.0),
        ];

        let grenades = extract_grenades(&timeline(), &events, &[], &[], &[]);

        assert_eq!(grenades.len(), 1);
        assert_eq!(grenades[0].kind, GrenadeKind::Smoke);
        assert_eq!(grenades[0].landed.as_ref().unwrap().seconds, 103.75);
    }

    #[test]
    fn a_smoke_lasts_until_the_game_removes_it() {
        let expired = |tick, entity| event("smokegrenade_expired", tick, vec![("entityid", Variant::I32(entity))]);
        let events = [
            throw(100, "weapon_smokegrenade", 1.0),
            landing("smokegrenade_detonate", 164, 1.0),
            expired(1444, 164),
            // Same entity number, reused later on.
            expired(5000, 164),
        ];

        let grenades = extract_grenades(&timeline(), &events, &[], &[], &[]);
        assert_eq!(grenades[0].expired_seconds, Some(22.5625));
    }

    #[test]
    fn blinds_go_to_the_flash_that_caused_them() {
        let state = |tick, player_id, team, blind_seconds| Sample {
            tick,
            player_id,
            team,
            position: Vec3 { x: 2.0, y: 0.0, z: 0.0 },
            pitch: 0.0,
            airborne: false,
            crouched: false,
            yaw: 0.0,
            health: 100,
            weapon: None,
            blind_seconds,
            seen_by: vec![],
        };
        let events = [
            throw(100, "weapon_flashbang", 1.0),
            throw(120, "weapon_flashbang", 1.0),
            throw(140, "weapon_flashbang", 1.0),
            landing("flashbang_detonate", 210, 1.0),
            landing("flashbang_detonate", 230, 900.0),
            landing("flashbang_detonate", 230, 1.0),
        ];
        assert_eq!(wanted_ticks(&events).collect::<Vec<_>>(), [209, 210, 229, 230, 229, 230]);
        let samples = [
            state(229, ENEMY, Team::Defense, 0.0),
            state(230, ENEMY, Team::Defense, 2.5),
            // Blind again before the end of the first one.
            state(229, 2, Team::Attack, 4.0),
            state(230, 2, Team::Attack, 3.0),
            // Still blind from another flash, which this one did not change.
            state(229, 12, Team::Defense, 1.5),
            state(230, 12, Team::Defense, 1.5),
            // Alive again: nothing to compare with.
            state(230, 13, Team::Defense, 1.0),
        ];

        let grenades = extract_grenades(&timeline(), &events, &[], &samples, &[]);

        assert_eq!((&grenades[0].blinds, &grenades[1].blinds), (&vec![], &vec![]));
        assert_eq!(
            grenades[2].blinds,
            vec![
                Blind { player_id: ENEMY, seconds: 2.5, enemy: true },
                Blind { player_id: 2, seconds: 3.0, enemy: false },
            ],
        );
    }

    #[test]
    fn damage_is_what_enemies_really_lost() {
        let events = [
            throw(100, "weapon_hegrenade", 1.0),
            throw(150, "weapon_molotov", 1.0),
            hurt(200, "ak47", ENEMY, 3, 30),
            landing("hegrenade_detonate", 210, 1.0),
            hurt(210, "hegrenade", ENEMY, 3, 0),
            hurt(210, "hegrenade", 2, 2, 60),
            landing("inferno_startburn", 240, 1.0),
            hurt(300, "inferno", 12, 3, 92),
            hurt(310, "inferno", 12, 3, 80),
        ];

        let grenades = extract_grenades(&timeline(), &events, &[], &[], &[]);

        assert_eq!((grenades[0].damage, grenades[1].damage), (30, 20));
    }
}
