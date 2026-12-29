use crate::stats::PlayerId;

// A single snapshot per round-player (e.g. one defender-setup position) is
// enough for a static heatmap, but not for detecting habits like peek timing,
// rotation speed, or over-extension - that needs a trail of samples across
// the round. 2s is a middle ground: dense enough to see movement patterns,
// far short of storing every recorded tick (which would blow up
// player_positions - see #68).
pub const SAMPLE_INTERVAL_TICKS: i32 = 2 * TICK_RATE;

pub const TICK_RATE: i32 = 64;

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    pub fn minus(&self, other: &Vec3) -> Vec3 {
        Vec3 { x: self.x - other.x, y: self.y - other.y, z: self.z - other.z }
    }

    pub fn times(&self, factor: f64) -> Vec3 {
        Vec3 { x: self.x * factor, y: self.y * factor, z: self.z * factor }
    }

    pub fn length(&self) -> f64 {
        (self.x * self.x + self.y * self.y + self.z * self.z).sqrt()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Team {
    Attack,
    Defense,
}

/// Where a living player stands once the round is live.
#[derive(Debug, Clone, PartialEq)]
pub struct PositionEvent {
    pub round: u32,
    /// Tick at which the round went live, after the freeze time.
    pub live_tick: i64,
    pub tick: i64,
    pub team: Team,
    pub player_id: PlayerId,
    pub position: Vec3,
    /// Name the game gives to the area, such as "BombsiteA".
    pub callout: Option<String>,
    pub equipment_value: i64,
    pub money: i64,
    pub inventory: Vec<String>,
}

impl PositionEvent {
    pub fn round_seconds(&self) -> f64 {
        (self.tick - self.live_tick) as f64 / TICK_RATE as f64
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BoundingBox {
    pub min: Vec3,
    pub max: Vec3,
}

impl BoundingBox {
    pub fn contains(&self, point: &Vec3) -> bool {
        point.x >= self.min.x
            && point.x <= self.max.x
            && point.y >= self.min.y
            && point.y <= self.max.y
            && point.z >= self.min.z
            && point.z <= self.max.z
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Zone {
    pub name: String,
    pub bounds: BoundingBox,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ZonePresence {
    pub zone_name: String,
    pub percentage: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum TacticalRole {
    Anchor(String),
    Rotator,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TacticalProfile {
    pub player_id: PlayerId,
    pub role: TacticalRole,
    pub zone_presence: Vec<ZonePresence>,
}

/// Keeps one position per player for each sampling interval of a round: the
/// earliest one, closest to the start of the interval.
pub fn sample_positions(mut events: Vec<PositionEvent>) -> Vec<PositionEvent> {
    events.sort_by_key(|event| (event.round, event.player_id, event.tick));
    events.dedup_by_key(|event| {
        let interval = (event.tick - event.live_tick).div_euclid(SAMPLE_INTERVAL_TICKS as i64);
        (event.round, event.player_id, interval)
    });
    events
}

pub fn compute_zone_presence(events: &[PositionEvent], zones: &[Zone], player_id: PlayerId) -> Vec<ZonePresence> {
    let player_events: Vec<&PositionEvent> = events.iter().filter(|e| e.player_id == player_id).collect();
    let total = player_events.len();

    if total == 0 {
        return vec![];
    }

    zones
        .iter()
        .map(|zone| {
            let count = player_events.iter().filter(|e| zone.bounds.contains(&e.position)).count();
            ZonePresence {
                zone_name: zone.name.clone(),
                percentage: count as f64 / total as f64 * 100.0,
            }
        })
        .collect()
}

pub fn assign_tactical_roles(events: &[PositionEvent], zones: &[Zone], threshold_percentage: f64) -> Vec<TacticalProfile> {
    let mut player_ids: std::collections::BTreeSet<PlayerId> = std::collections::BTreeSet::new();
    for event in events {
        player_ids.insert(event.player_id);
    }

    player_ids
        .into_iter()
        .filter_map(|player_id| {
            let zone_presence = compute_zone_presence(events, zones, player_id);
            let dominant = zone_presence.iter().fold(None, |best: Option<&ZonePresence>, current| {
                match best {
                    Some(current_best) if current_best.percentage >= current.percentage => Some(current_best),
                    _ => Some(current),
                }
            })?;

            let role = if dominant.percentage >= threshold_percentage {
                TacticalRole::Anchor(dominant.zone_name.clone())
            } else {
                TacticalRole::Rotator
            };

            Some(TacticalProfile { player_id, role, zone_presence })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zone(name: &str, min: Vec3, max: Vec3) -> Zone {
        Zone { name: name.to_string(), bounds: BoundingBox { min, max } }
    }

    #[test]
    fn bounding_box_contains_checks_all_axes() {
        let bounds = BoundingBox {
            min: Vec3 { x: 0.0, y: 0.0, z: 0.0 },
            max: Vec3 { x: 10.0, y: 10.0, z: 10.0 },
        };

        assert!(bounds.contains(&Vec3 { x: 5.0, y: 5.0, z: 5.0 }));
        assert!(!bounds.contains(&Vec3 { x: 11.0, y: 5.0, z: 5.0 }));
        assert!(!bounds.contains(&Vec3 { x: 5.0, y: -1.0, z: 5.0 }));
    }

    fn position_at(round: u32, player_id: PlayerId, tick: i64, x: f64, y: f64) -> PositionEvent {
        PositionEvent {
            round,
            live_tick: 0,
            tick,
            team: Team::Defense,
            player_id,
            position: Vec3 { x, y, z: 0.0 },
            callout: None,
            equipment_value: 0,
            money: 0,
            inventory: vec![],
        }
    }

    #[test]
    fn sample_positions_keeps_the_earliest_one_of_each_interval() {
        let interval = SAMPLE_INTERVAL_TICKS as i64;
        let at = |player_id, tick| position_at(1, player_id, tick, 0.0, 0.0);

        let samples = sample_positions(vec![at(1, 2), at(1, 1), at(1, interval), at(1, interval + 1), at(2, 1)]);

        let kept: Vec<(PlayerId, i64)> = samples.iter().map(|sample| (sample.player_id, sample.tick)).collect();
        assert_eq!(kept, vec![(1, 1), (1, interval), (2, 1)]);
    }

    #[test]
    fn round_seconds_count_from_the_end_of_the_freeze_time() {
        let position = PositionEvent { live_tick: 1000, ..position_at(1, 1, 1000 + 10 * TICK_RATE as i64, 0.0, 0.0) };
        assert_eq!(position.round_seconds(), 10.0);
    }

    #[test]
    fn zone_presence_computes_percentage_per_zone() {
        let player: PlayerId = 1;
        let site_a = zone("A", Vec3 { x: 0.0, y: 0.0, z: 0.0 }, Vec3 { x: 10.0, y: 10.0, z: 10.0 });
        let site_b = zone("B", Vec3 { x: 100.0, y: 100.0, z: 0.0 }, Vec3 { x: 110.0, y: 110.0, z: 10.0 });

        let events = vec![
            position_at(1, player, 0, 5.0, 5.0),
            position_at(2, player, 0, 5.0, 5.0),
            position_at(3, player, 0, 105.0, 105.0),
            position_at(4, player, 0, 5.0, 5.0),
        ];

        let presence = compute_zone_presence(&events, &[site_a, site_b], player);

        assert_eq!(presence[0].zone_name, "A");
        assert_eq!(presence[0].percentage, 75.0);
        assert_eq!(presence[1].zone_name, "B");
        assert_eq!(presence[1].percentage, 25.0);
    }

    #[test]
    fn assign_tactical_roles_labels_anchor_above_threshold() {
        let player: PlayerId = 1;
        let site_a = zone("A", Vec3 { x: 0.0, y: 0.0, z: 0.0 }, Vec3 { x: 10.0, y: 10.0, z: 10.0 });
        let site_b = zone("B", Vec3 { x: 100.0, y: 100.0, z: 0.0 }, Vec3 { x: 110.0, y: 110.0, z: 10.0 });

        let events = vec![
            position_at(1, player, 0, 5.0, 5.0),
            position_at(2, player, 0, 5.0, 5.0),
            position_at(3, player, 0, 5.0, 5.0),
            position_at(4, player, 0, 105.0, 105.0),
        ];

        let profiles = assign_tactical_roles(&events, &[site_a, site_b], 70.0);

        assert_eq!(profiles.len(), 1);
        assert_eq!(profiles[0].role, TacticalRole::Anchor("A".to_string()));
    }

    #[test]
    fn assign_tactical_roles_labels_rotator_below_threshold() {
        let player: PlayerId = 1;
        let site_a = zone("A", Vec3 { x: 0.0, y: 0.0, z: 0.0 }, Vec3 { x: 10.0, y: 10.0, z: 10.0 });
        let site_b = zone("B", Vec3 { x: 100.0, y: 100.0, z: 0.0 }, Vec3 { x: 110.0, y: 110.0, z: 10.0 });

        let events = vec![
            position_at(1, player, 0, 5.0, 5.0),
            position_at(2, player, 0, 105.0, 105.0),
        ];

        let profiles = assign_tactical_roles(&events, &[site_a, site_b], 70.0);

        assert_eq!(profiles.len(), 1);
        assert_eq!(profiles[0].role, TacticalRole::Rotator);
    }
}
