//! What is needed to play a round again on the radar: where every player was
//! several times per second, and the kills, grenades and bomb along the way.

use std::collections::BTreeMap;
use std::io::{Read, Write};

use demoparser2::second_pass::game_events::GameEvent;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde::Serialize;

use crate::demo::{field_f64, field_u64};
use crate::error::BoxError;
use crate::grenades::{Grenade, GrenadeKind};
use crate::kills::Kill;
use crate::rounds::{Round, Timeline};
use crate::spatial::{PositionEvent, Team, Vec3, TICK_RATE};
use crate::stats::PlayerId;

/// Events to request from the demo, on top of `bomb_planted` and `bomb_defused`.
pub const BOMB_EVENTS: [&str; 3] = ["bomb_dropped", "bomb_pickup", "bomb_exploded"];

/// Eight frames per second.
const FRAME_TICKS: i32 = TICK_RATE / 8;

/// How long to go on once a round is decided, to see the last duels.
const AFTERMATH_TICKS: i32 = 5 * TICK_RATE;

/// The players come back to life shortly before the next round is announced.
const RESPAWN_TICKS: i32 = TICK_RATE;

/// How far apart a throw and the first position of the grenade can be.
const MAX_THROW_DELAY_SECONDS: f64 = 1.0;

/// Used when the demo does not say when a grenade fades.
const SMOKE_SECONDS: f64 = 20.0;
const FIRE_SECONDS: f64 = 7.0;

/// State of a living player on one tick.
#[derive(Debug, Clone, PartialEq)]
pub struct Sample {
    pub tick: i32,
    pub player_id: PlayerId,
    pub team: Team,
    pub position: Vec3,
    pub pitch: f64,
    pub yaw: f64,
    pub airborne: bool,
    pub crouched: bool,
    pub health: i64,
    pub weapon: Option<String>,
    /// How long the last flash blinds them for, 0 once it is over.
    pub blind_seconds: f64,
    /// Players of any team who see them, as the game knows it.
    pub seen_by: Vec<PlayerId>,
}

/// Where a flying grenade was on one tick.
#[derive(Debug, Clone, PartialEq)]
pub struct ProjectileSample {
    pub tick: i32,
    pub entity_id: i64,
    pub kind: GrenadeKind,
    pub thrower_id: PlayerId,
    pub position: Vec3,
}

/// The rounds of a demo one after the other, each compressed on its own so
/// that a single one can be read.
#[derive(Debug, Default, PartialEq)]
pub struct Replay {
    pub bytes: Vec<u8>,
    pub rounds: Vec<ReplayRound>,
}

/// Where a round is in the file.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ReplayRound {
    pub number: u32,
    pub offset: usize,
    pub length: usize,
}

impl Replay {
    /// Puts other numbers in place of players who asked to be left out.
    pub fn replace_players(&mut self, aliases: &[(i64, i64)]) -> Result<(), BoxError> {
        let mut replaced = Replay::default();
        for round in &self.rounds {
            let mut content = String::new();
            GzDecoder::new(&self.bytes[round.offset..round.offset + round.length]).read_to_string(&mut content)?;
            for (player, alias) in aliases {
                content = content.replace(&format!("\"{player}\""), &format!("\"{alias}\""));
            }
            replaced.add_round(round.number, content.as_bytes())?;
        }
        *self = replaced;
        Ok(())
    }

    fn add_round(&mut self, number: u32, content: &[u8]) -> Result<(), BoxError> {
        let offset = self.bytes.len();
        let mut encoder = GzEncoder::new(&mut self.bytes, Compression::best());
        encoder.write_all(content)?;
        encoder.finish()?;
        self.rounds.push(ReplayRound { number, offset, length: self.bytes.len() - offset });
        Ok(())
    }
}

/// The series are stored as the difference with the previous value, which
/// compresses to a third of the size.
#[derive(Debug, Serialize)]
struct Track {
    steamid: String,
    side: &'static str,
    /// Frame of the first value. The last one is when the player died.
    from: usize,
    x: Vec<i64>,
    y: Vec<i64>,
    z: Vec<i64>,
    yaw: Vec<i64>,
    health: Vec<i64>,
    /// Positions in the list of weapons of the round.
    weapon: Vec<i64>,
}

#[derive(Debug, Serialize)]
struct Path {
    from: usize,
    x: Vec<i64>,
    y: Vec<i64>,
    z: Vec<i64>,
}

#[derive(Debug, Serialize)]
struct Moment {
    seconds: f64,
    x: i64,
    y: i64,
    z: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReplayKill {
    seconds: f64,
    attacker: Option<String>,
    victim: String,
    assister: Option<String>,
    flash_assist: bool,
    weapon: Option<String>,
    headshot: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReplayGrenade {
    kind: String,
    thrower: String,
    side: &'static str,
    thrown: Option<Moment>,
    landed: Option<Moment>,
    /// When the smoke or the fire is gone.
    ended_seconds: Option<f64>,
    path: Option<Path>,
    blinds: Vec<ReplayBlind>,
}

#[derive(Debug, Serialize)]
struct ReplayBlind {
    steamid: String,
    seconds: f64,
}

#[derive(Debug, Serialize)]
struct BombEvent {
    seconds: f64,
    state: &'static str,
    /// Who carries, dropped, planted or defused it.
    steamid: Option<String>,
    /// Where it lies, unless someone carries it.
    position: Option<[i64; 3]>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RoundReplay {
    round: u32,
    frames_per_second: i32,
    frame_count: usize,
    weapons: Vec<String>,
    players: Vec<Track>,
    kills: Vec<ReplayKill>,
    grenades: Vec<ReplayGrenade>,
    bomb: Vec<BombEvent>,
}

/// Ticks to read, two for each frame: some demos only have one tick out of two.
pub fn wanted_ticks(timeline: &Timeline) -> Vec<i32> {
    timeline
        .rounds
        .iter()
        .flat_map(|round| {
            (round.live_tick..=last_tick(round)).step_by(FRAME_TICKS as usize).flat_map(|tick| [tick, tick + 1])
        })
        .collect()
}

fn last_tick(round: &Round) -> i32 {
    (round.end_tick + AFTERMATH_TICKS).min(round.last_tick - RESPAWN_TICKS).max(round.end_tick)
}

pub struct Sources<'a> {
    pub timeline: &'a Timeline,
    pub samples: &'a [Sample],
    pub projectiles: &'a [ProjectileSample],
    pub kills: &'a [Kill],
    pub grenades: &'a [Grenade],
    pub game_events: &'a [GameEvent],
    /// Only used to know who starts a round with the bomb.
    pub positions: &'a [PositionEvent],
}

pub fn build(sources: &Sources) -> Result<Replay, BoxError> {
    let mut replay = Replay::default();
    for round in &sources.timeline.rounds {
        let content = serde_json::to_vec(&build_round(round, sources))?;
        replay.add_round(round.number, &content)?;
    }
    Ok(replay)
}

fn build_round(round: &Round, sources: &Sources) -> RoundReplay {
    let ticks = round.live_tick..=last_tick(round) + 1;
    let mut by_player: BTreeMap<PlayerId, Vec<&Sample>> = BTreeMap::new();
    for sample in sources.samples.iter().filter(|sample| ticks.contains(&sample.tick)) {
        by_player.entry(sample.player_id).or_default().push(sample);
    }

    let mut weapons: Vec<String> = Vec::new();
    let players: Vec<Track> =
        by_player.into_iter().filter_map(|(id, samples)| track(id, samples, round, &mut weapons)).collect();

    RoundReplay {
        round: round.number,
        frames_per_second: TICK_RATE / FRAME_TICKS,
        frame_count: ((last_tick(round) - round.live_tick) / FRAME_TICKS) as usize + 1,
        weapons,
        players,
        kills: kills_of(round, sources),
        grenades: replay_grenades(round, sources),
        bomb: bomb_events(round, sources),
    }
}

fn frame_of(tick: i32, round: &Round) -> usize {
    ((tick - round.live_tick) / FRAME_TICKS) as usize
}

/// One value per frame from the first to the last known. A frame missing from
/// the demo repeats the previous one.
fn per_frame<T: Clone>(mut known: Vec<(usize, T)>) -> Option<(usize, Vec<T>)> {
    known.sort_by_key(|(frame, _)| *frame);
    let from = known.first()?.0;
    let mut values: Vec<T> = Vec::new();
    for (frame, value) in known {
        while from + values.len() < frame {
            values.push(values[values.len() - 1].clone());
        }
        if from + values.len() == frame {
            values.push(value);
        }
    }
    Some((from, values))
}

fn differences(values: impl Iterator<Item = i64>) -> Vec<i64> {
    let mut previous = 0;
    values.map(|value| value - std::mem::replace(&mut previous, value)).collect()
}

fn track(player_id: PlayerId, samples: Vec<&Sample>, round: &Round, weapons: &mut Vec<String>) -> Option<Track> {
    let team = samples.first()?.team;
    let (from, samples) = per_frame(samples.into_iter().map(|sample| (frame_of(sample.tick, round), sample)).collect())?;
    let weapon: Vec<i64> = samples
        .iter()
        .map(|sample| {
            let name = sample.weapon.as_deref().unwrap_or_default();
            let index = weapons.iter().position(|known| known == name).unwrap_or_else(|| {
                weapons.push(name.to_string());
                weapons.len() - 1
            });
            index as i64
        })
        .collect();
    let series = |read: fn(&Sample) -> f64| differences(samples.iter().map(|sample| read(sample).round() as i64));
    Some(Track {
        steamid: player_id.to_string(),
        side: side(team),
        from,
        x: series(|sample| sample.position.x),
        y: series(|sample| sample.position.y),
        z: series(|sample| sample.position.z),
        yaw: series(|sample| sample.yaw),
        health: series(|sample| sample.health as f64),
        weapon: differences(weapon.into_iter()),
    })
}

fn side(team: Team) -> &'static str {
    match team {
        Team::Attack => "t",
        Team::Defense => "ct",
    }
}

fn moment(seconds: f64, position: &Vec3) -> Moment {
    Moment {
        seconds: hundredths(seconds),
        x: position.x.round() as i64,
        y: position.y.round() as i64,
        z: position.z.round() as i64,
    }
}

fn hundredths(seconds: f64) -> f64 {
    (seconds * 100.0).round() / 100.0
}

fn kills_of(round: &Round, sources: &Sources) -> Vec<ReplayKill> {
    let end = round.seconds_at(last_tick(round));
    let shown = sources.kills.iter().filter(|kill| kill.round == round.number && kill.seconds <= end);
    shown.map(replay_kill).collect()
}

fn replay_kill(kill: &Kill) -> ReplayKill {
    ReplayKill {
        seconds: hundredths(kill.seconds),
        attacker: kill.attacker.as_ref().map(|attacker| attacker.player_id.to_string()),
        victim: kill.victim.player_id.to_string(),
        assister: kill.assister_id.map(|id| id.to_string()),
        flash_assist: kill.flash_assist,
        weapon: kill.weapon.clone(),
        headshot: kill.headshot,
    }
}

fn replay_grenades(round: &Round, sources: &Sources) -> Vec<ReplayGrenade> {
    let mut flights = flights(round, sources.projectiles);
    sources
        .grenades
        .iter()
        .filter(|grenade| grenade.round == round.number)
        .map(|grenade| {
            let path = grenade.thrown.as_ref().and_then(|thrown| {
                let delay = |flight: &Flight| flight.start_seconds(round) - thrown.seconds;
                let index = flights
                    .iter()
                    .enumerate()
                    .filter(|(_, flight)| flight.kind == grenade.kind && flight.thrower_id == grenade.thrower_id)
                    .filter(|(_, flight)| delay(flight).abs() <= MAX_THROW_DELAY_SECONDS)
                    .min_by(|(_, a), (_, b)| delay(a).abs().total_cmp(&delay(b).abs()))
                    .map(|(index, _)| index)?;
                let landed = grenade.landed.as_ref().map(|landed| landed.seconds);
                flights.swap_remove(index).path(round, landed)
            });
            let lasts = match grenade.kind {
                GrenadeKind::Smoke => Some(SMOKE_SECONDS),
                GrenadeKind::Molotov => Some(FIRE_SECONDS),
                GrenadeKind::Flash | GrenadeKind::He => None,
            };
            let ended = grenade.landed.as_ref().and_then(|landed| Some(landed.seconds + lasts?));
            ReplayGrenade {
                kind: format!("{:?}", grenade.kind).to_lowercase(),
                thrower: grenade.thrower_id.to_string(),
                side: side(grenade.team),
                thrown: grenade.thrown.as_ref().map(|spot| moment(spot.seconds, &spot.position)),
                landed: grenade.landed.as_ref().map(|spot| moment(spot.seconds, &spot.position)),
                ended_seconds: grenade.expired_seconds.or(ended).map(hundredths),
                path,
                blinds: grenade
                    .blinds
                    .iter()
                    .map(|blind| ReplayBlind { steamid: blind.player_id.to_string(), seconds: hundredths(blind.seconds) })
                    .collect(),
            }
        })
        .collect()
}

/// Consecutive positions of the same grenade.
struct Flight<'a> {
    kind: GrenadeKind,
    thrower_id: PlayerId,
    samples: Vec<&'a ProjectileSample>,
}

fn flights<'a>(round: &Round, projectiles: &'a [ProjectileSample]) -> Vec<Flight<'a>> {
    let ticks = round.live_tick..=last_tick(round) + 1;
    let mut samples: Vec<&ProjectileSample> =
        projectiles.iter().filter(|sample| ticks.contains(&sample.tick)).collect();
    samples.sort_by_key(|sample| (sample.entity_id, sample.tick));
    let mut flights: Vec<Flight> = Vec::new();
    for sample in samples {
        // The game reuses the identifier of an entity once it is gone.
        match flights.last_mut() {
            Some(flight)
                if flight.samples.last().is_some_and(|last| {
                    last.entity_id == sample.entity_id && sample.tick - last.tick <= 2 * FRAME_TICKS
                }) && flight.kind == sample.kind
                    && flight.thrower_id == sample.thrower_id =>
            {
                flight.samples.push(sample)
            }
            _ => flights.push(Flight { kind: sample.kind, thrower_id: sample.thrower_id, samples: vec![sample] }),
        }
    }
    flights
}

impl Flight<'_> {
    fn start_seconds(&self, round: &Round) -> f64 {
        round.seconds_at(self.samples[0].tick)
    }

    /// A smoke stays where it landed until it fades: only the flight matters.
    fn path(&self, round: &Round, landed_seconds: Option<f64>) -> Option<Path> {
        let known = self
            .samples
            .iter()
            .filter(|sample| landed_seconds.is_none_or(|landed| round.seconds_at(sample.tick) <= landed))
            .map(|sample| (frame_of(sample.tick, round), sample.position))
            .collect();
        let (from, positions) = per_frame(known)?;
        let series = |read: fn(&Vec3) -> f64| differences(positions.iter().map(|position| read(position).round() as i64));
        Some(Path { from, x: series(|p| p.x), y: series(|p| p.y), z: series(|p| p.z) })
    }
}

fn bomb_events(round: &Round, sources: &Sources) -> Vec<BombEvent> {
    let mut events: Vec<BombEvent> = Vec::new();
    let carrier = sources
        .positions
        .iter()
        .filter(|position| position.round == round.number && position.inventory.iter().any(|item| item == "C4 Explosive"))
        .min_by_key(|position| position.tick);
    if let Some(carrier) = carrier {
        events.push(BombEvent {
            seconds: 0.0,
            state: "carried",
            steamid: Some(carrier.player_id.to_string()),
            position: None,
        });
    }

    let mut in_round: Vec<&GameEvent> =
        sources.game_events.iter().filter(|event| (round.live_tick..=last_tick(round)).contains(&event.tick)).collect();
    in_round.sort_by_key(|event| event.tick);
    for event in in_round {
        let state = match event.name.as_str() {
            "bomb_pickup" => "carried",
            "bomb_dropped" => "dropped",
            "bomb_planted" => "planted",
            "bomb_defused" => "defused",
            "bomb_exploded" => "exploded",
            _ => continue,
        };
        let coordinate = |axis: &str| field_f64(&event.fields, axis).map(|value| value.round() as i64);
        let position = match state {
            "dropped" | "planted" => match (coordinate("user_X"), coordinate("user_Y"), coordinate("user_Z")) {
                (Some(x), Some(y), Some(z)) => Some([x, y, z]),
                _ => None,
            },
            // Once planted, it does not move.
            "defused" | "exploded" => events.iter().rev().find(|event| event.state == "planted").and_then(|event| event.position),
            _ => None,
        };
        events.push(BombEvent {
            seconds: hundredths(round.seconds_at(event.tick)),
            state,
            steamid: field_u64(&event.fields, "user_steamid").filter(|&id| id != 0).map(|id| id.to_string()),
            position,
        });
    }
    events
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grenades::Spot;
    use demoparser2::second_pass::game_events::EventField;
    use demoparser2::second_pass::variants::Variant;
    use serde_json::{json, Value};

    const PLAYER: PlayerId = 1;

    fn timeline() -> Timeline {
        let round = |number, start_tick| Round {
            number,
            start_tick,
            live_tick: start_tick + 100,
            end_tick: start_tick + 164,
            last_tick: start_tick + 264,
        };
        Timeline { rounds: vec![round(1, 0), round(2, 1000)] }
    }

    fn at(x: f64) -> Vec3 {
        Vec3 { x, y: 0.0, z: 0.0 }
    }

    fn sample(tick: i32, x: f64) -> Sample {
        Sample {
            tick,
            player_id: PLAYER,
            team: Team::Attack,
            position: at(x),
            pitch: 0.0,
            airborne: false,
            crouched: false,
            yaw: 90.0,
            health: 100,
            weapon: Some("AK-47".to_string()),
            blind_seconds: 0.0,
            seen_by: vec![],
        }
    }

    fn sources<'a>(timeline: &'a Timeline) -> Sources<'a> {
        Sources {
            timeline,
            samples: &[],
            projectiles: &[],
            kills: &[],
            grenades: &[],
            game_events: &[],
            positions: &[],
        }
    }

    fn read_round(replay: &Replay, index: usize) -> Value {
        let ReplayRound { offset, length, .. } = replay.rounds[index];
        let mut content = String::new();
        GzDecoder::new(&replay.bytes[offset..offset + length]).read_to_string(&mut content).unwrap();
        serde_json::from_str(&content).unwrap()
    }

    #[test]
    fn a_player_who_asked_is_left_out() {
        let mut replay = Replay::default();
        replay.add_round(1, br#"{"players":[{"steamid":"76561190000000001","x":[76561190000000001]},{"steamid":"2"}]}"#).unwrap();
        replay.add_round(2, br#"{"kills":[{"attacker":"76561190000000001","victim":"2"}]}"#).unwrap();
        replay.replace_players(&[(76561190000000001, 1000001)]).unwrap();
        assert_eq!(replay.rounds.iter().map(|round| round.number).collect::<Vec<_>>(), [1, 2]);
        assert_eq!(read_round(&replay, 0)["players"][0]["steamid"], "1000001");
        assert_eq!(read_round(&replay, 0)["players"][1]["steamid"], "2");
        assert_eq!(read_round(&replay, 1), json!({ "kills": [{ "attacker": "1000001", "victim": "2" }] }));
    }

    #[test]
    fn a_round_goes_on_a_little_after_it_is_decided() {
        let ticks = wanted_ticks(&timeline());
        assert_eq!(ticks[..4], [100, 101, 108, 109]);
        assert!(ticks.contains(&196) && !ticks.contains(&204));
    }

    #[test]
    fn each_round_can_be_read_alone() {
        let timeline = timeline();
        // Frame 2 of the first round is missing from the demo.
        let samples = [sample(100, 10.0), sample(101, 11.0), sample(109, 20.0), sample(124, 50.0), sample(1100, 7.0)];
        let replay = build(&Sources { samples: &samples, ..sources(&timeline) }).unwrap();

        let first = read_round(&replay, 0);
        assert_eq!((first["round"].clone(), first["frameCount"].clone()), (json!(1), json!(13)));
        assert_eq!(first["weapons"], json!(["AK-47"]));
        assert_eq!(first["players"][0]["x"], json!([10, 10, 0, 30]));
        assert_eq!(first["players"][0]["health"], json!([100, 0, 0, 0]));
        assert_eq!(read_round(&replay, 1)["players"][0]["x"], json!([7]));
    }

    #[test]
    fn a_grenade_follows_its_flight_until_it_lands() {
        let timeline = timeline();
        let flying = |tick, x| ProjectileSample {
            tick,
            entity_id: 9,
            kind: GrenadeKind::Smoke,
            thrower_id: PLAYER,
            position: at(x),
        };
        let spot = |seconds, x| Some(Spot { seconds, position: at(x), callout: None });
        let grenade = Grenade {
            round: 1,
            kind: GrenadeKind::Smoke,
            thrower_id: PLAYER,
            team: Team::Attack,
            thrown: spot(0.1, 0.0),
            throw: None,
            landed: spot(0.25, 40.0),
            damage: 0,
            blinds: vec![],
            expired_seconds: None,
        };
        let projectiles = [flying(108, 5.0), flying(116, 40.0), flying(124, 40.0)];
        let replay =
            build(&Sources { projectiles: &projectiles, grenades: &[grenade], ..sources(&timeline) }).unwrap();

        let smoke = &read_round(&replay, 0)["grenades"][0];
        assert_eq!(smoke["path"], json!({ "from": 1, "x": [5, 35], "y": [0, 0], "z": [0, 0] }));
        assert_eq!(smoke["endedSeconds"], json!(20.25));
    }

    #[test]
    fn the_bomb_is_followed_from_hand_to_hand() {
        let timeline = timeline();
        let event = |name: &str, tick, x: Option<f32>| {
            let field = |name: &str, data| EventField { name: name.to_string(), data: Some(data) };
            let mut fields = vec![field("user_steamid", Variant::U64(PLAYER))];
            if let Some(x) = x {
                fields.extend([("user_X", x), ("user_Y", 0.0), ("user_Z", 0.0)].map(|(name, v)| field(name, Variant::F32(v))));
            }
            GameEvent { name: name.to_string(), fields, tick }
        };
        let game_events = [
            event("bomb_exploded", 164, None),
            event("bomb_planted", 132, Some(30.0)),
            event("bomb_dropped", 90, Some(1.0)), // still in freeze time
        ];
        let carrier = PositionEvent {
            round: 1,
            live_tick: 100,
            tick: 100,
            team: Team::Attack,
            player_id: 2,
            position: at(0.0),
            callout: None,
            equipment_value: 0,
            money: 0,
            inventory: vec!["C4 Explosive".to_string()],
        };
        let replay =
            build(&Sources { game_events: &game_events, positions: &[carrier], ..sources(&timeline) }).unwrap();

        assert_eq!(
            read_round(&replay, 0)["bomb"],
            json!([
                { "seconds": 0.0, "state": "carried", "steamid": "2", "position": null },
                { "seconds": 0.5, "state": "planted", "steamid": "1", "position": [30, 0, 0] },
                { "seconds": 1.0, "state": "exploded", "steamid": "1", "position": [30, 0, 0] },
            ])
        );
    }
}
