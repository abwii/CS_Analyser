//! How a player aims before and when they shoot. How long they take to hit an
//! enemy is left out: the game only says twice per second who is seen, which is
//! longer than the time to measure. Over one match, both counts below depend on
//! chance as much as on the player: they need several to say something.

use std::collections::{BTreeMap, HashMap, HashSet};

use demoparser2::second_pass::game_events::GameEvent;

use crate::demo::{field_f64, field_string, field_u64};
use crate::replay::Sample;
use crate::rounds::Timeline;
use crate::spatial::TICK_RATE;
use crate::stats::PlayerId;

const RIFLES: [&str; 7] = [
    "weapon_ak47",
    "weapon_m4a1",
    "weapon_m4a1_silencer",
    "weapon_famas",
    "weapon_galilar",
    "weapon_aug",
    "weapon_sg556",
];

/// Under this speed, in game units per second, a rifle shoots straight.
const STILL_SPEED: f64 = 75.0;

/// Without a shot for this long, the next bullet is the first of a burst.
const BURST_PAUSE_TICKS: i32 = 20;

/// An enemy out of sight for this long is met again.
const LOST_TICKS: i32 = 3 * TICK_RATE;

/// How long before an enemy is seen the crosshair is looked at. What comes
/// after is already a reaction.
const BEFORE_SIGHT_TICKS: i32 = TICK_RATE / 4;

/// How far from the height of the head, in degrees, the crosshair is still at
/// the right height.
const LEVEL_DEGREES: f64 = 3.0;

const EYE_HEIGHT: f64 = 64.0;
const HEAD_HEIGHT: f64 = 62.0;
const CROUCH_DROP: f64 = 18.0;

/// A demo is precise when the angles of players who turn change on almost every
/// tick. Some sources only keep part of the ticks.
const TURN_DEGREES: f64 = 0.5;
const MIN_TURNS: usize = 100;
const MIN_REFRESHED: f64 = 0.9;

/// What a player did in a round.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Aim {
    /// Bursts with a rifle, and those whose first bullet was shot standing still.
    pub bursts: u32,
    pub still_bursts: u32,
    /// Enemies met, and those for whom the crosshair was already at head height.
    pub sights: u32,
    pub level_sights: u32,
}

/// Aim by round and player. None when the demo is not precise enough.
pub fn measure(timeline: &Timeline, game_events: &[GameEvent], samples: &[Sample]) -> Option<HashMap<(u32, PlayerId), Aim>> {
    let mut by_player: HashMap<PlayerId, BTreeMap<i32, &Sample>> = HashMap::new();
    for sample in samples {
        by_player.entry(sample.player_id).or_default().insert(sample.tick, sample);
    }
    if !is_precise(&by_player) {
        return None;
    }
    let mut aims = HashMap::new();
    count_bursts(timeline, game_events, &mut aims);
    count_sights(timeline, &by_player, &mut aims);
    Some(aims)
}

fn is_precise(by_player: &HashMap<PlayerId, BTreeMap<i32, &Sample>>) -> bool {
    let (mut turns, mut refreshed) = (0, 0);
    for track in by_player.values() {
        for (tick, sample) in track {
            let (Some(middle), Some(last)) = (track.get(&(tick + 1)), track.get(&(tick + 2))) else {
                continue;
            };
            if (last.yaw - sample.yaw).abs() > TURN_DEGREES {
                turns += 1;
                refreshed += usize::from(middle.yaw != sample.yaw && middle.yaw != last.yaw);
            }
        }
    }
    turns >= MIN_TURNS && refreshed as f64 >= MIN_REFRESHED * turns as f64
}

fn count_bursts(timeline: &Timeline, game_events: &[GameEvent], aims: &mut HashMap<(u32, PlayerId), Aim>) {
    let mut shots: Vec<(PlayerId, i32, Option<f64>)> = game_events
        .iter()
        .filter(|event| {
            event.name == "weapon_fire"
                && field_string(&event.fields, "weapon").is_some_and(|weapon| RIFLES.contains(&weapon.as_str()))
        })
        .filter_map(|event| {
            let speed = || Some(field_f64(&event.fields, "user_velocity_X")?.hypot(field_f64(&event.fields, "user_velocity_Y")?));
            Some((field_u64(&event.fields, "user_steamid")?, event.tick, speed()))
        })
        .collect();
    shots.sort_by_key(|(player_id, tick, _)| (*player_id, *tick));
    let mut previous = None;
    for (player_id, tick, speed) in shots {
        let goes_on = previous.is_some_and(|(player, last)| player == player_id && tick - last <= BURST_PAUSE_TICKS);
        previous = Some((player_id, tick));
        let (false, Some(speed), Some(round)) = (goes_on, speed, timeline.round_at(tick)) else {
            continue;
        };
        if tick < round.live_tick || tick > round.end_tick {
            continue;
        }
        let aim = aims.entry((round.number, player_id)).or_default();
        aim.bursts += 1;
        aim.still_bursts += u32::from(speed < STILL_SPEED);
    }
}

fn count_sights(timeline: &Timeline, by_player: &HashMap<PlayerId, BTreeMap<i32, &Sample>>, aims: &mut HashMap<(u32, PlayerId), Aim>) {
    for (enemy_id, track) in by_player {
        let mut last_seen: HashMap<PlayerId, i32> = HashMap::new();
        let mut watching: HashSet<PlayerId> = HashSet::new();
        for (&tick, enemy) in track {
            for &player_id in &enemy.seen_by {
                let met = !watching.contains(&player_id) && last_seen.get(&player_id).is_none_or(|last| tick - last > LOST_TICKS);
                last_seen.insert(player_id, tick);
                if !met || player_id == *enemy_id {
                    continue;
                }
                let before = tick - BEFORE_SIGHT_TICKS;
                let (Some(player), Some(target), Some(round)) = (
                    by_player.get(&player_id).and_then(|track| at(track, before)),
                    at(track, before),
                    timeline.round_at(before),
                ) else {
                    continue;
                };
                if player.team == target.team || before < round.live_tick || tick > round.end_tick {
                    continue;
                }
                let aim = aims.entry((round.number, player_id)).or_default();
                aim.sights += 1;
                aim.level_sights += u32::from(height_error(player, target).abs() <= LEVEL_DEGREES);
            }
            watching = enemy.seen_by.iter().copied().collect();
        }
    }
}

/// The sample of a tick, or of the one next to it.
fn at<'a>(track: &BTreeMap<i32, &'a Sample>, tick: i32) -> Option<&'a Sample> {
    track.range(tick - 1..=tick + 1).next().map(|(_, sample)| *sample)
}

/// How far the crosshair is from the height of the head, in degrees.
fn height_error(player: &Sample, target: &Sample) -> f64 {
    let drop = |sample: &Sample| if sample.crouched { CROUCH_DROP } else { 0.0 };
    let eye = player.position.z + EYE_HEIGHT - drop(player);
    let head = target.position.z + HEAD_HEIGHT - drop(target);
    let distance = (target.position.x - player.position.x).hypot(target.position.y - player.position.y);
    // Looking up is a negative pitch.
    -(head - eye).atan2(distance).to_degrees() - player.pitch
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rounds::Round;
    use crate::spatial::{Team, Vec3};
    use demoparser2::second_pass::game_events::EventField;
    use demoparser2::second_pass::variants::Variant;

    const SHOOTER: PlayerId = 1;
    const ENEMY: PlayerId = 2;

    fn timeline() -> Timeline {
        Timeline { rounds: vec![Round { number: 1, start_tick: 0, live_tick: 0, end_tick: 10_000, last_tick: 10_000 }] }
    }

    fn sample(tick: i32, player_id: PlayerId, x: f64, pitch: f64, yaw: f64, seen_by: &[PlayerId]) -> Sample {
        Sample {
            tick,
            player_id,
            team: if player_id == ENEMY { Team::Defense } else { Team::Attack },
            position: Vec3 { x, y: 0.0, z: 0.0 },
            pitch,
            yaw,
            airborne: false,
            crouched: false,
            health: 100,
            weapon: None,
            blind_seconds: 0.0,
            seen_by: seen_by.to_vec(),
        }
    }

    /// The shooter turns all the time and looks at the given height, with the
    /// enemy in sight on some ticks.
    fn samples(pitch: f64, seen: impl Fn(i32) -> bool) -> Vec<Sample> {
        (0..600)
            .flat_map(|tick| {
                let seen_by: &[PlayerId] = if seen(tick) { &[SHOOTER] } else { &[] };
                [sample(tick, SHOOTER, 0.0, pitch, tick as f64, &[]), sample(tick, ENEMY, 1000.0, 0.0, 0.0, seen_by)]
            })
            .collect()
    }

    fn shot(tick: i32, weapon: &str, speed: f32) -> GameEvent {
        let field = |name: &str, data| EventField { name: name.to_string(), data: Some(data) };
        GameEvent {
            name: "weapon_fire".to_string(),
            tick,
            fields: vec![
                field("user_steamid", Variant::U64(SHOOTER)),
                field("weapon", Variant::String(weapon.to_string())),
                field("user_velocity_X", Variant::F32(speed)),
                field("user_velocity_Y", Variant::F32(0.0)),
            ],
        }
    }

    #[test]
    fn counts_the_first_bullet_of_each_burst_with_a_rifle() {
        let shots = [
            shot(100, "weapon_ak47", 10.0),
            shot(106, "weapon_ak47", 200.0),
            shot(112, "weapon_ak47", 200.0),
            shot(200, "weapon_ak47", 200.0),
            shot(300, "weapon_awp", 0.0),
        ];
        let aims = measure(&timeline(), &shots, &samples(0.0, |_| false)).unwrap();
        assert_eq!(aims[&(1, SHOOTER)], Aim { bursts: 2, still_bursts: 1, ..Aim::default() });
    }

    #[test]
    fn looks_at_the_height_of_the_crosshair_before_an_enemy_is_seen() {
        // Seen twice within 3 seconds: the enemy is only met once.
        let seen = |tick| (100..130).contains(&tick) || tick > 200;
        let level = measure(&timeline(), &[], &samples(1.0, seen)).unwrap();
        assert_eq!(level[&(1, SHOOTER)], Aim { sights: 1, level_sights: 1, ..Aim::default() });
        let low = measure(&timeline(), &[], &samples(10.0, seen)).unwrap();
        assert_eq!(low[&(1, SHOOTER)], Aim { sights: 1, level_sights: 0, ..Aim::default() });
    }

    #[test]
    fn says_nothing_of_a_demo_that_skips_ticks() {
        let mut halved = samples(0.0, |tick| tick > 100);
        for sample in &mut halved {
            sample.yaw = f64::from(sample.tick / 2);
        }
        assert_eq!(measure(&timeline(), &[], &halved), None);
        assert_eq!(measure(&timeline(), &[], &[]), None);
    }
}
