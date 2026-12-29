//! What each player owned in a round, and the grenades they died with.

use std::collections::BTreeMap;

use crate::aim::Aim;
use crate::kills::Kill;
use crate::spatial::{PositionEvent, Team};
use crate::stats::PlayerId;
use crate::summary::BUY_TIME_TICKS;

/// Weapons a player always has or that fit next to a primary one.
const SECONDARY: [&str; 16] = [
    "Glock-18",
    "USP-S",
    "P2000",
    "P250",
    "Five-SeveN",
    "Tec-9",
    "CZ75-Auto",
    "Dual Berettas",
    "Desert Eagle",
    "R8 Revolver",
    "Zeus x27",
    "C4 Explosive",
    "Knife",
    "knife",
    "knife_t",
    "Medi-Shot",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlayerRound {
    pub round: u32,
    pub player_id: PlayerId,
    pub team: Team,
    pub equipment: i64,
    pub money: i64,
    /// None when the player only had a pistol.
    pub primary_weapon: Option<String>,
    /// Price of the grenades still held when dying, None for a survivor.
    pub unused_utility: Option<i64>,
    /// None when the demo is not precise enough.
    pub aim: Option<Aim>,
}

/// Expects every position read, in any order, among them one just before each
/// death.
pub fn summarize_player_rounds(positions: &[PositionEvent], kills: &[Kill]) -> Vec<PlayerRound> {
    let mut by_player: BTreeMap<(u32, PlayerId), Vec<&PositionEvent>> = BTreeMap::new();
    for position in positions {
        by_player.entry((position.round, position.player_id)).or_default().push(position);
    }
    by_player
        .into_iter()
        .filter_map(|((round, player_id), mut samples)| {
            samples.sort_by_key(|sample| sample.tick);
            let bought = || samples.iter().filter(|sample| sample.tick <= sample.live_tick + BUY_TIME_TICKS);
            // Throwing a grenade lowers the value, buying late raises it.
            let richest = bought().max_by_key(|sample| sample.equipment_value)?;
            let died = kills.iter().any(|kill| kill.round == round && kill.victim.player_id == player_id);
            Some(PlayerRound {
                round,
                player_id,
                team: richest.team,
                equipment: richest.equipment_value,
                money: richest.money,
                primary_weapon: bought().next_back().and_then(|sample| primary_weapon(&sample.inventory)),
                unused_utility: samples.last().filter(|_| died).map(|last| utility_value(&last.inventory)),
                aim: None,
            })
        })
        .collect()
}

fn primary_weapon(inventory: &[String]) -> Option<String> {
    inventory
        .iter()
        .find(|item| {
            let item = item.as_str();
            grenade_price(item).is_none()
                && !SECONDARY.contains(&item)
                && !item.ends_with("Knife")
                && !["Bayonet", "M9 Bayonet", "Karambit", "Shadow Daggers"].contains(&item)
        })
        .cloned()
}

fn utility_value(inventory: &[String]) -> i64 {
    inventory.iter().filter_map(|item| grenade_price(item)).sum()
}

fn grenade_price(item: &str) -> Option<i64> {
    match item {
        "Flashbang" => Some(200),
        "High Explosive Grenade" | "Smoke Grenade" => Some(300),
        "Molotov" => Some(400),
        "Incendiary Grenade" => Some(500),
        "Decoy Grenade" => Some(50),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kills::Fighter;
    use crate::spatial::Vec3;

    fn sample(player_id: PlayerId, tick: i64, equipment_value: i64, inventory: &[&str]) -> PositionEvent {
        PositionEvent {
            round: 1,
            live_tick: 0,
            tick,
            team: Team::Attack,
            player_id,
            position: Vec3 { x: 0.0, y: 0.0, z: 0.0 },
            callout: None,
            equipment_value,
            money: 100,
            inventory: inventory.iter().map(|item| item.to_string()).collect(),
        }
    }

    #[test]
    fn a_loadout_is_read_once_the_player_has_bought() {
        let positions = [
            sample(1, 6400, 200, &["Glock-18", "Flashbang", "Flashbang"]),
            sample(1, 0, 4500, &["Karambit", "Glock-18", "Smoke Grenade", "Flashbang"]),
            sample(1, 128, 5000, &["Karambit", "Glock-18", "Flashbang", "AWP"]),
            sample(2, 0, 800, &["knife_t", "Tec-9"]),
        ];
        let kill = Kill {
            round: 1,
            seconds: 101.0,
            weapon: None,
            headshot: false,
            attacker: None,
            victim: Fighter { player_id: 1, team: Team::Attack, position: None, callout: None },
            victim_weapon: None,
            assister_id: None,
            flash_assist: false,
        };

        let rounds = summarize_player_rounds(&positions, &[kill]);
        assert_eq!(rounds.len(), 2);
        assert_eq!(rounds[0].primary_weapon.as_deref(), Some("AWP"));
        assert_eq!((rounds[0].equipment, rounds[0].unused_utility), (5000, Some(400)));
        assert_eq!((rounds[1].primary_weapon.as_deref(), rounds[1].unused_utility), (None, None));
    }
}
