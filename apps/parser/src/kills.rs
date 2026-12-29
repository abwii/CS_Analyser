//! Who killed whom, from where, during the rounds that count.

use std::collections::{BTreeMap, HashMap};

use demoparser2::second_pass::game_events::{EventField, GameEvent};

use crate::demo::{field_bool, field_f64, field_string, field_team, field_u64, LAST_PLACE_NAME};
use crate::replay::Sample;
use crate::rounds::Timeline;
use crate::spatial::{Team, Vec3, TICK_RATE};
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
    /// What the victim held, named like `weapon`.
    pub victim_weapon: Option<String>,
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
                victim_weapon: None,
                assister_id: field_u64(fields, "assister_steamid"),
                flash_assist: field_bool(fields, "assistedflash").unwrap_or(false),
            })
        })
        .collect()
}

/// How long before a death the last weapon seen in hand still counts.
const HELD_TICKS: i32 = TICK_RATE / 2;

/// Adds what each victim held. The death itself no longer tells: the weapon
/// has already fallen.
pub fn arm_victims(kills: &mut [Kill], timeline: &Timeline, samples: &[Sample]) {
    let mut held: HashMap<PlayerId, BTreeMap<i32, &str>> = HashMap::new();
    for sample in samples {
        if let Some(weapon) = &sample.weapon {
            held.entry(sample.player_id).or_default().insert(sample.tick, weapon);
        }
    }
    for kill in kills {
        let Some(round) = timeline.rounds.iter().find(|round| round.number == kill.round) else {
            continue;
        };
        let tick = round.live_tick + (kill.seconds * f64::from(TICK_RATE)).round() as i32;
        kill.victim_weapon = held
            .get(&kill.victim.player_id)
            .and_then(|held| held.range(tick - HELD_TICKS..=tick).next_back())
            .map(|(_, name)| kill_name(name).to_string());
    }
}

/// The name a kill gives to a weapon known by its name in the inventory.
fn kill_name(item: &str) -> &'static str {
    match item {
        "AK-47" => "ak47",
        "M4A4" => "m4a1",
        "M4A1-S" => "m4a1_silencer",
        "Galil AR" => "galilar",
        "FAMAS" => "famas",
        "AUG" => "aug",
        "SG 553" => "sg556",
        "AWP" => "awp",
        "SSG 08" => "ssg08",
        "SCAR-20" => "scar20",
        "G3SG1" => "g3sg1",
        "MAC-10" => "mac10",
        "MP9" => "mp9",
        "MP7" => "mp7",
        "MP5-SD" => "mp5sd",
        "UMP-45" => "ump45",
        "P90" => "p90",
        "PP-Bizon" => "bizon",
        "Nova" => "nova",
        "XM1014" => "xm1014",
        "MAG-7" => "mag7",
        "Sawed-Off" => "sawedoff",
        "Negev" => "negev",
        "M249" => "m249",
        "Glock-18" => "glock",
        "USP-S" => "usp_silencer",
        "P2000" => "hkp2000",
        "P250" => "p250",
        "Dual Berettas" => "elite",
        "Five-SeveN" => "fiveseven",
        "Tec-9" => "tec9",
        "CZ75-Auto" => "cz75a",
        "Desert Eagle" => "deagle",
        "R8 Revolver" => "revolver",
        "High Explosive Grenade" => "hegrenade",
        "Molotov" => "molotov",
        "Incendiary Grenade" => "incgrenade",
        "Flashbang" => "flashbang",
        "Smoke Grenade" => "smokegrenade",
        "Decoy Grenade" => "decoy",
        "Zeus x27" => "taser",
        "C4 Explosive" => "c4",
        // Every skin of a knife has its own name.
        _ => "knife",
    }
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
                victim_weapon: None,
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

    #[test]
    fn a_victim_held_the_last_weapon_seen() {
        let fields = || vec![("user_steamid", Variant::U64(2)), ("user_team_num", Variant::U32(3))];
        let mut kills = extract_kills(&timeline(), &[death(1280, fields()), death(3000, fields())]);
        let held = |tick, weapon: &str| Sample {
            tick,
            player_id: 2,
            team: Team::Defense,
            position: Vec3 { x: 0.0, y: 0.0, z: 0.0 },
            pitch: 0.0,
            yaw: 0.0,
            airborne: false,
            crouched: false,
            health: 100,
            weapon: Some(weapon.to_string()),
            blind_seconds: 0.0,
            seen_by: vec![],
        };
        arm_victims(&mut kills, &timeline(), &[held(1264, "AWP"), held(1272, "USP-S"), held(1290, "AK-47")]);
        assert_eq!(kills[0].victim_weapon.as_deref(), Some("usp_silencer"));
        assert_eq!(kills[1].victim_weapon, None);
        assert_eq!(kill_name("Karambit"), "knife");
    }
}
