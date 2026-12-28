//! Who killed whom, from where, during the rounds that count.

use demoparser2::second_pass::game_events::{EventField, GameEvent};

use crate::demo::{field_bool, field_f64, field_string, field_team, field_u64, LAST_PLACE_NAME};
use crate::rounds::Timeline;
use crate::spatial::{Team, Vec3};
use crate::stats::PlayerId;

/// A player involved in a kill, where they stood at that moment.
#[derive(Debug, Clone, PartialEq)]
pub struct Fighter {
    pub player_id: PlayerId,
    pub team: Team,
    pub position: Option<Vec3>,
    pub callout: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Kill {
    pub round: u32,
    /// Seconds since the end of the freeze time.
    pub seconds: f64,
    pub weapon: Option<String>,
    pub headshot: bool,
    /// None for a fall or the bomb.
    pub attacker: Option<Fighter>,
    pub victim: Fighter,
    pub assister_id: Option<PlayerId>,
    /// The assist is a flash rather than damage.
    pub flash_assist: bool,
}

pub fn extract_kills(timeline: &Timeline, game_events: &[GameEvent]) -> Vec<Kill> {
    let mut deaths: Vec<&GameEvent> = game_events.iter().filter(|event| event.name == "player_death").collect();
    deaths.sort_by_key(|event| event.tick);
    deaths
        .into_iter()
        .filter_map(|event| {
            let round = timeline.round_at(event.tick)?;
            let fields = &event.fields;
            Some(Kill {
                round: round.number,
                seconds: round.seconds_at(event.tick),
                weapon: field_string(fields, "weapon"),
                headshot: field_bool(fields, "headshot").unwrap_or(false),
                attacker: fighter(fields, "attacker"),
                victim: fighter(fields, "user")?,
                assister_id: field_u64(fields, "assister_steamid"),
                flash_assist: field_bool(fields, "assistedflash").unwrap_or(false),
            })
        })
        .collect()
}

fn fighter(fields: &[EventField], who: &str) -> Option<Fighter> {
    let coordinate = |axis: &str| field_f64(fields, &format!("{who}_{axis}"));
    let position = match (coordinate("X"), coordinate("Y"), coordinate("Z")) {
        (Some(x), Some(y), Some(z)) => Some(Vec3 { x, y, z }),
        _ => None,
    };
    Some(Fighter {
        player_id: field_u64(fields, &format!("{who}_steamid"))?,
        team: field_team(fields, &format!("{who}_team_num"))?,
        position,
        callout: field_string(fields, &format!("{who}_{LAST_PLACE_NAME}")).filter(|name| !name.is_empty()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rounds::Round;
    use demoparser2::second_pass::variants::Variant;

    fn death(tick: i32, fields: Vec<(&str, Variant)>) -> GameEvent {
        let fields =
            fields.into_iter().map(|(name, data)| EventField { name: name.to_string(), data: Some(data) }).collect();
        GameEvent { name: "player_death".to_string(), fields, tick }
    }

    fn timeline() -> Timeline {
        Timeline { rounds: vec![Round { number: 1, start_tick: 0, live_tick: 640, end_tick: 6400, last_tick: 7000 }] }
    }

    #[test]
    fn a_kill_keeps_both_players_and_the_flash() {
        let kills = extract_kills(
            &timeline(),
            &[death(
                1280,
                vec![
                    ("attacker_steamid", Variant::U64(1)),
                    ("attacker_team_num", Variant::U32(2)),
                    ("attacker_X", Variant::F32(10.0)),
                    ("attacker_Y", Variant::F32(20.0)),
                    ("attacker_Z", Variant::F32(30.0)),
                    ("attacker_last_place_name", Variant::String("ARamp".to_string())),
                    ("user_steamid", Variant::U64(2)),
                    ("user_team_num", Variant::U32(3)),
                    ("user_last_place_name", Variant::String(String::new())),
                    ("assister_steamid", Variant::U64(3)),
                    ("assistedflash", Variant::Bool(true)),
                    ("headshot", Variant::Bool(true)),
                    ("weapon", Variant::String("ak47".to_string())),
                ],
            )],
        );

        assert_eq!(
            kills,
            vec![Kill {
                round: 1,
                seconds: 10.0,
                weapon: Some("ak47".to_string()),
                headshot: true,
                attacker: Some(Fighter {
                    player_id: 1,
                    team: Team::Attack,
                    position: Some(Vec3 { x: 10.0, y: 20.0, z: 30.0 }),
                    callout: Some("ARamp".to_string()),
                }),
                victim: Fighter { player_id: 2, team: Team::Defense, position: None, callout: None },
                assister_id: Some(3),
                flash_assist: true,
            }]
        );
    }

    #[test]
    fn a_fall_has_no_attacker_and_the_warmup_does_not_count() {
        let fields = || vec![("user_steamid", Variant::U64(2)), ("user_team_num", Variant::U32(3))];
        let kills = extract_kills(&timeline(), &[death(1280, fields()), death(9000, fields())]);
        assert_eq!(kills.len(), 1);
        assert_eq!(kills[0].attacker, None);
    }
}
