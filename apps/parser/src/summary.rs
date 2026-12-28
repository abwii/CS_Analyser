//! What happened in each round: who won, where the bomb went, who bought what.

use std::collections::{BTreeMap, HashMap};

use demoparser2::second_pass::game_events::GameEvent;

use crate::demo::{field_string, Player, LAST_PLACE_NAME};
use crate::rounds::{Round, Timeline};
use crate::spatial::{PositionEvent, Team, SAMPLE_INTERVAL_TICKS, TICK_RATE};
use crate::stats::PlayerId;

/// Players can still buy this long after the freeze time, and teams with money
/// often do.
const BUY_TIME_TICKS: i64 = 20 * TICK_RATE as i64;

/// Average a team owns per player when a pistol round goes live, equipment and
/// money together: $800 to spend and the free pistol, plus some margin for
/// picked up weapons. Losing a round pays at least $1,400.
const PISTOL_MAX_WORTH_PER_PLAYER: i64 = 1_200;

/// Equipment value of a whole team once it has bought.
const FORCE_MIN_EQUIPMENT: i64 = 10_000;
const FULL_MIN_EQUIPMENT: i64 = 20_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Buy {
    Pistol,
    Eco,
    Force,
    Full,
}

/// Read when the team's equipment is worth the most during the buy time.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Economy {
    pub equipment: i64,
    pub money: i64,
}

impl Economy {
    fn worth(&self) -> i64 {
        self.equipment + self.money
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TeamBuy {
    pub economy: Economy,
    pub buy: Buy,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Bomb {
    pub site: Option<&'static str>,
    pub planted_seconds: f64,
    pub defused_seconds: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RoundSummary {
    pub number: u32,
    pub duration_seconds: f64,
    pub winner: Option<Team>,
    pub end_reason: Option<String>,
    /// Side the T team of this round ended the match on: 2 for T, 3 for CT.
    pub t_team_number: Option<i32>,
    pub bomb: Option<Bomb>,
    pub attack: TeamBuy,
    pub defense: TeamBuy,
}

pub fn summarize_rounds(
    timeline: &Timeline,
    game_events: &[GameEvent],
    positions: &[PositionEvent],
    players: &[Player],
) -> Vec<RoundSummary> {
    let final_sides: HashMap<PlayerId, i32> = players.iter().map(|p| (p.steamid, p.team_number)).collect();
    timeline
        .rounds
        .iter()
        .map(|round| {
            let end = game_events.iter().find(|event| event.name == "round_end" && event.tick == round.end_tick);
            let end_field = |name| end.and_then(|event| field_string(&event.fields, name));
            let buy_time: Vec<&PositionEvent> = positions
                .iter()
                .filter(|p| p.round == round.number && p.tick <= p.live_tick + BUY_TIME_TICKS)
                .collect();
            RoundSummary {
                number: round.number,
                duration_seconds: seconds_into(round, round.end_tick),
                winner: end_field("winner").and_then(|winner| match winner.as_str() {
                    "T" => Some(Team::Attack),
                    "CT" => Some(Team::Defense),
                    _ => None,
                }),
                end_reason: end_field("reason"),
                t_team_number: t_team_number(&buy_time, &final_sides),
                bomb: find_bomb(round, game_events),
                attack: team_buy(&buy_time, Team::Attack),
                defense: team_buy(&buy_time, Team::Defense),
            }
        })
        .collect()
}

fn seconds_into(round: &Round, tick: i32) -> f64 {
    (tick - round.live_tick) as f64 / TICK_RATE as f64
}

fn find_bomb(round: &Round, game_events: &[GameEvent]) -> Option<Bomb> {
    let find = |name: &str| {
        game_events.iter().find(|event| event.name == name && (round.live_tick..=round.end_tick).contains(&event.tick))
    };
    let planted = find("bomb_planted")?;
    // The event names the site by an entity number that changes with the map,
    // but the planter stands on it.
    let site = field_string(&planted.fields, &format!("user_{LAST_PLACE_NAME}")).and_then(|place| match place.as_str() {
        "BombsiteA" => Some("A"),
        "BombsiteB" => Some("B"),
        _ => None,
    });
    Some(Bomb {
        site,
        planted_seconds: seconds_into(round, planted.tick),
        defused_seconds: find("bomb_defused").map(|defused| seconds_into(round, defused.tick)),
    })
}

fn t_team_number(buy_time: &[&PositionEvent], final_sides: &HashMap<PlayerId, i32>) -> Option<i32> {
    let ended_on = |side| {
        buy_time.iter().filter(|p| p.team == Team::Attack && final_sides.get(&p.player_id) == Some(&side)).count()
    };
    let (as_t, as_ct) = (ended_on(2), ended_on(3));
    match as_t.cmp(&as_ct) {
        std::cmp::Ordering::Greater => Some(2),
        std::cmp::Ordering::Less => Some(3),
        std::cmp::Ordering::Equal => None,
    }
}

fn team_buy(buy_time: &[&PositionEvent], team: Team) -> TeamBuy {
    let mut players_when_live = 0;
    let mut by_sample: BTreeMap<i64, Economy> = BTreeMap::new();
    for p in buy_time.iter().filter(|p| p.team == team) {
        let sample = (p.tick - p.live_tick) / SAMPLE_INTERVAL_TICKS as i64;
        let economy = by_sample.entry(sample).or_default();
        economy.equipment += p.equipment_value;
        economy.money += p.money;
        if sample == 0 {
            players_when_live += 1;
        }
    }

    let when_live = by_sample.get(&0).copied().unwrap_or_default();
    // On equal values the earliest sample wins, before anyone dies.
    let bought = by_sample.into_values().rev().max_by_key(|economy| economy.equipment).unwrap_or_default();
    let buy = if when_live.worth() <= PISTOL_MAX_WORTH_PER_PLAYER * players_when_live {
        Buy::Pistol
    } else if bought.equipment < FORCE_MIN_EQUIPMENT {
        Buy::Eco
    } else if bought.equipment < FULL_MIN_EQUIPMENT {
        Buy::Force
    } else {
        Buy::Full
    };
    TeamBuy { economy: bought, buy }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spatial::Vec3;
    use demoparser2::second_pass::game_events::EventField;
    use demoparser2::second_pass::variants::Variant;

    const LIVE_TICK: i32 = 1000;

    fn round() -> Round {
        Round { number: 1, start_tick: 0, live_tick: LIVE_TICK, end_tick: LIVE_TICK + 60 * TICK_RATE, last_tick: 9000 }
    }

    /// Five players of a team, each with the same equipment and money.
    fn team_at(team: Team, seconds: i32, equipment_value: i64, money: i64) -> Vec<PositionEvent> {
        let first_id = if team == Team::Attack { 1 } else { 11 };
        (first_id..first_id + 5)
            .map(|player_id| PositionEvent {
                round: 1,
                live_tick: LIVE_TICK as i64,
                tick: (LIVE_TICK + seconds * TICK_RATE) as i64,
                team,
                player_id,
                position: Vec3 { x: 0.0, y: 0.0, z: 0.0 },
                callout: None,
                equipment_value,
                money,
            })
            .collect()
    }

    fn event(name: &str, seconds: i32, fields: &[(&str, &str)]) -> GameEvent {
        let fields = fields
            .iter()
            .map(|(name, value)| EventField { name: name.to_string(), data: Some(Variant::String(value.to_string())) })
            .collect();
        GameEvent { name: name.to_string(), fields, tick: LIVE_TICK + seconds * TICK_RATE }
    }

    fn buy_of(samples: &[Vec<PositionEvent>]) -> TeamBuy {
        let samples: Vec<&PositionEvent> = samples.iter().flatten().collect();
        team_buy(&samples, Team::Attack)
    }

    #[test]
    fn buys_are_classified_from_what_the_team_owns() {
        let cases = [
            (850, 150, Buy::Pistol),
            (200, 1_400, Buy::Eco),
            (1_999, 0, Buy::Eco),
            (2_000, 0, Buy::Force),
            (3_999, 0, Buy::Force),
            (4_000, 0, Buy::Full),
        ];
        for (equipment, money, expected) in cases {
            assert_eq!(buy_of(&[team_at(Team::Attack, 0, equipment, money)]).buy, expected, "{equipment} + {money}");
        }
    }

    #[test]
    fn a_purchase_after_the_freeze_time_counts() {
        let late = buy_of(&[team_at(Team::Attack, 0, 200, 9_000), team_at(Team::Attack, 4, 5_000, 4_200)]);
        assert_eq!(late, TeamBuy { economy: Economy { equipment: 25_000, money: 21_000 }, buy: Buy::Full });

        let thrown_grenades = buy_of(&[team_at(Team::Attack, 0, 4_500, 0), team_at(Team::Attack, 4, 3_900, 0)]);
        assert_eq!(thrown_grenades.economy.equipment, 22_500);
    }

    #[test]
    fn a_round_is_summed_up() {
        let round = round();
        let events = [
            event("bomb_planted", 30, &[("user_last_place_name", "BombsiteB")]),
            event("bomb_defused", 60, &[]),
            event("round_end", 60, &[("winner", "CT"), ("reason", "bomb_defused")]),
        ];
        let positions = [team_at(Team::Attack, 0, 850, 150), team_at(Team::Defense, 0, 5_000, 0)].concat();
        // The T of this round ended the match as CT.
        let players: Vec<Player> =
            (1..=5).map(|steamid| Player { steamid, name: String::new(), team_number: 3 }).collect();

        let rounds = summarize_rounds(&Timeline { rounds: vec![round] }, &events, &positions, &players);

        assert_eq!(rounds.len(), 1);
        assert_eq!(rounds[0].duration_seconds, 60.0);
        assert_eq!(rounds[0].winner, Some(Team::Defense));
        assert_eq!(rounds[0].end_reason.as_deref(), Some("bomb_defused"));
        assert_eq!(rounds[0].t_team_number, Some(3));
        assert_eq!(rounds[0].bomb, Some(Bomb { site: Some("B"), planted_seconds: 30.0, defused_seconds: Some(60.0) }));
        assert_eq!((rounds[0].attack.buy, rounds[0].defense.buy), (Buy::Pistol, Buy::Full));
    }

    #[test]
    fn a_bomb_planted_in_another_round_is_ignored() {
        assert_eq!(find_bomb(&round(), &[event("bomb_planted", 70, &[])]), None);
    }
}
