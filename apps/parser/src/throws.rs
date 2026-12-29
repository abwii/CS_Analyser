//! How a grenade was thrown: enough to stand at the same place and throw it
//! again.

use std::collections::{BTreeMap, HashMap};

use demoparser2::second_pass::game_events::GameEvent;

use crate::grenades::{thrown_kind, GrenadeKind};
use crate::replay::{ProjectileSample, Sample};
use crate::spatial::{Vec3, TICK_RATE};
use crate::stats::PlayerId;

/// The grenade leaves the hand a little after the shot is fired: 6 ticks, or
/// 13 when the player jumps with it.
const MAX_RELEASE_TICKS: i32 = 16;
const USUAL_RELEASE_TICKS: i32 = 6;

/// How far back to look for the place a player started from.
const RUN_UP_TICKS: i32 = 2 * TICK_RATE;
const RUN_UP_STEP: i32 = 2;

/// Speeds in game units per second. Someone who stops still slides a little.
const STILL_SPEED: f64 = 5.0;
const MOVING_SPEED: f64 = 40.0;

/// Speed of a grenade thrown with the left button, with both, and with the
/// right one: 675, 440 and 202. These are the halfway marks.
const MEDIUM_OR_FULL: f64 = 557.0;
const LIGHT_OR_MEDIUM: f64 = 321.0;

/// How much of the speed of the player goes to the grenade.
const INHERITED: f64 = 1.25;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Style {
    Stand,
    Run,
    Jump,
    RunJump,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Strength {
    Full,
    Medium,
    Light,
}

impl Style {
    /// As the database has it.
    pub fn name(self) -> &'static str {
        match self {
            Style::Stand => "stand",
            Style::Run => "run",
            Style::Jump => "jump",
            Style::RunJump => "run_jump",
        }
    }
}

impl Strength {
    pub fn name(self) -> &'static str {
        match self {
            Strength::Full => "full",
            Strength::Medium => "medium",
            Strength::Light => "light",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Throw {
    pub style: Style,
    /// None when the grenade was not seen flying.
    pub strength: Option<Strength>,
    pub crouched: bool,
    /// Where the player stood before running or jumping.
    pub from: Vec3,
    /// Whether they stood still there: only then can it be done again.
    pub steady: bool,
    pub pitch: f64,
    pub yaw: f64,
}

fn fired(game_events: &[GameEvent]) -> impl Iterator<Item = i32> + '_ {
    game_events.iter().filter(|event| thrown_kind(event).is_some()).map(|event| event.tick)
}

/// Ticks at which the state of the players is needed.
pub fn state_ticks(game_events: &[GameEvent]) -> impl Iterator<Item = i32> + '_ {
    fired(game_events)
        .flat_map(|tick| (tick - RUN_UP_TICKS..tick).step_by(RUN_UP_STEP as usize).chain(tick..=tick + MAX_RELEASE_TICKS))
}

/// Ticks at which the position of the flying grenades is needed.
pub fn projectile_ticks(game_events: &[GameEvent]) -> impl Iterator<Item = i32> + '_ {
    fired(game_events).flat_map(|tick| tick..=tick + MAX_RELEASE_TICKS + 1)
}

/// The state of the players and the grenades around the throws.
pub struct Sources<'a> {
    states: HashMap<PlayerId, BTreeMap<i32, &'a Sample>>,
    flying: HashMap<(PlayerId, GrenadeKind), BTreeMap<(i64, i32), Vec3>>,
}

impl<'a> Sources<'a> {
    pub fn new(samples: &'a [Sample], projectiles: &[ProjectileSample]) -> Self {
        let mut sources = Sources { states: HashMap::new(), flying: HashMap::new() };
        for sample in samples {
            sources.states.entry(sample.player_id).or_default().insert(sample.tick, sample);
        }
        for seen in projectiles {
            let flights = sources.flying.entry((seen.thrower_id, seen.kind)).or_default();
            flights.insert((seen.entity_id, seen.tick), seen.position);
        }
        sources
    }

    /// Reads the throw a player fired on a tick.
    pub fn describe(&self, player_id: PlayerId, kind: GrenadeKind, tick: i32) -> Option<Throw> {
        let states = self.states.get(&player_id)?;
        let released = self.released(player_id, kind, tick);
        let release_tick = released.map_or(tick + USUAL_RELEASE_TICKS, |(first, ..)| first);
        let (_, state) = states.range(tick..=release_tick).next_back()?;
        let velocity = velocity(states, state.tick).unwrap_or_default();

        // A player in the air left the ground a moment before: what matters is
        // how they were moving then.
        let ground_tick = if state.airborne {
            states.range(tick - RUN_UP_TICKS..=state.tick).rev().find(|(_, s)| !s.airborne).map(|(&tick, _)| tick)
        } else {
            Some(state.tick)
        };
        // Falling from somewhere, and thrown on the way.
        let ground_tick = ground_tick?;
        let still = states
            .range(tick - RUN_UP_TICKS..=ground_tick)
            .rev()
            .find(|(&tick, s)| !s.airborne && speed(states, tick).is_some_and(|speed| speed < STILL_SPEED));
        let moving = speed(states, ground_tick).is_some_and(|speed| speed > MOVING_SPEED);
        let from = still.map(|(_, s)| *s).or_else(|| states.get(&ground_tick).copied())?;

        Some(Throw {
            style: match (state.airborne, moving) {
                (false, false) => Style::Stand,
                (false, true) => Style::Run,
                (true, false) => Style::Jump,
                (true, true) => Style::RunJump,
            },
            strength: released.map(|(_, speed)| {
                let own = speed.minus(&velocity.times(INHERITED)).length();
                if own > MEDIUM_OR_FULL {
                    Strength::Full
                } else if own > LIGHT_OR_MEDIUM {
                    Strength::Medium
                } else {
                    Strength::Light
                }
            }),
            crouched: state.crouched,
            from: from.position,
            steady: still.is_some(),
            pitch: state.pitch,
            yaw: state.yaw,
        })
    }

    /// When a grenade left the hand of a player, and its speed.
    fn released(&self, player_id: PlayerId, kind: GrenadeKind, fired: i32) -> Option<(i32, Vec3)> {
        let seen = self.flying.get(&(player_id, kind))?;
        let mut first: HashMap<i64, (i32, Vec3)> = HashMap::new();
        for (&(entity_id, tick), position) in seen {
            if !(fired..=fired + MAX_RELEASE_TICKS + 1).contains(&tick) {
                continue;
            }
            match first.get(&entity_id) {
                None => {
                    first.insert(entity_id, (tick, *position));
                }
                // One that was there already belongs to an earlier throw.
                Some(&(start, from)) if start > fired && tick > start => {
                    return Some((start, position.minus(&from).times(TICK_RATE as f64 / (tick - start) as f64)));
                }
                Some(_) => {}
            }
        }
        None
    }
}

/// Speed of a player on a tick, from the known position before it.
fn velocity(states: &BTreeMap<i32, &Sample>, tick: i32) -> Option<Vec3> {
    let now = states.get(&tick)?;
    let (&before_tick, before) = states.range(tick - 4 * RUN_UP_STEP..tick).next_back()?;
    Some(now.position.minus(&before.position).times(TICK_RATE as f64 / (tick - before_tick) as f64))
}

/// The same on the ground: going up a slope is not faster.
fn speed(states: &BTreeMap<i32, &Sample>, tick: i32) -> Option<f64> {
    velocity(states, tick).map(|velocity| velocity.x.hypot(velocity.y))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spatial::Team;

    const PLAYER: PlayerId = 7;
    const FIRED: i32 = 1000;

    fn at(x: f64, z: f64) -> Vec3 {
        Vec3 { x, y: 0.0, z }
    }

    /// States of a player from the run-up to after the throw.
    fn states(read: impl Fn(i32) -> (Vec3, bool)) -> Vec<Sample> {
        (FIRED - RUN_UP_TICKS..FIRED + MAX_RELEASE_TICKS)
            .map(|tick| {
                let (position, airborne) = read(tick - FIRED);
                Sample {
                    tick,
                    player_id: PLAYER,
                    team: Team::Attack,
                    position,
                    pitch: -20.0,
                    // Tells which tick the angle was read on.
                    yaw: (tick - FIRED) as f64,
                    airborne,
                    crouched: false,
                    health: 100,
                    weapon: None,
                    blind_seconds: 0.0,
                    seen_by: vec![],
                }
            })
            .collect()
    }

    fn flying(entity_id: i64, from_tick: i32, speed: f64) -> Vec<ProjectileSample> {
        (from_tick..FIRED + MAX_RELEASE_TICKS)
            .map(|tick| ProjectileSample {
                tick,
                entity_id,
                kind: GrenadeKind::Smoke,
                thrower_id: PLAYER,
                position: at((tick - from_tick) as f64 * speed / TICK_RATE as f64, 0.0),
            })
            .collect()
    }

    fn describe(samples: &[Sample], projectiles: &[ProjectileSample]) -> Option<Throw> {
        Sources::new(samples, projectiles).describe(PLAYER, GrenadeKind::Smoke, FIRED)
    }

    #[test]
    fn a_player_who_stands_still() {
        let samples = states(|_| (at(50.0, 0.0), false));
        for (speed, strength) in [(675.0, Strength::Full), (440.0, Strength::Medium), (202.0, Strength::Light)] {
            // An earlier smoke is still flying, and must not be taken for this one.
            let projectiles = [flying(3, FIRED - 5, 90.0), flying(9, FIRED + 6, speed)].concat();
            let throw = describe(&samples, &projectiles).unwrap();
            assert_eq!((throw.style, throw.strength, throw.steady), (Style::Stand, Some(strength), true));
            assert_eq!((throw.from, throw.pitch, throw.yaw), (at(50.0, 0.0), -20.0, 6.0));
        }
    }

    #[test]
    fn a_jump_is_thrown_from_where_the_player_stood() {
        let samples = states(|tick| (at(50.0, f64::from(tick.max(0) * 4)), tick > 0));
        let throw = describe(&samples, &flying(9, FIRED + 13, 675.0)).unwrap();
        assert_eq!((throw.style, throw.steady, throw.from), (Style::Jump, true, at(50.0, 0.0)));
        assert_eq!(throw.yaw, 13.0);
    }

    #[test]
    fn a_run_up_starts_where_the_player_last_stopped() {
        let running = |tick: i32| at(f64::from((tick + 40).max(0)) * 4.0, 0.0);
        let throw = describe(&states(|tick| (running(tick), false)), &flying(9, FIRED + 6, 675.0 + 1.25 * 256.0)).unwrap();
        assert_eq!((throw.style, throw.strength), (Style::Run, Some(Strength::Full)));
        assert_eq!((throw.from, throw.steady), (at(0.0, 0.0), true));

        let throw = describe(&states(|tick| (running(tick), tick > 2)), &[]).unwrap();
        assert_eq!((throw.style, throw.strength, throw.steady), (Style::RunJump, None, true));
    }

    #[test]
    fn a_player_who_never_stopped_has_no_steady_place() {
        let samples = states(|tick| (at(f64::from(tick) * 4.0, 0.0), false));
        let throw = describe(&samples, &[]).unwrap();
        assert_eq!((throw.style, throw.steady, throw.from), (Style::Run, false, at(24.0, 0.0)));
    }

    #[test]
    fn a_throw_without_any_state_is_not_described() {
        assert_eq!(describe(&[], &flying(9, FIRED + 6, 675.0)), None);
    }
}
