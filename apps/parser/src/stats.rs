pub type PlayerId = u64;

const FULL_HEALTH: u32 = 100;

/// A death counts as traded when the killer falls within 5 seconds, at the 64
/// ticks per second CS2 demos are recorded at.
const TRADE_WINDOW_TICKS: i32 = 5 * 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KillEvent {
    pub round: u32,
    pub tick: i32,
    pub attacker_id: Option<PlayerId>,
    pub attacker_team: Option<u8>,
    pub victim_id: PlayerId,
    pub victim_team: Option<u8>,
    pub assister_id: Option<PlayerId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DamageEvent {
    pub round: u32,
    pub attacker_id: PlayerId,
    pub attacker_team: Option<u8>,
    pub victim_id: PlayerId,
    pub victim_team: Option<u8>,
    pub damage: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RoundEndEvent {
    pub round: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MatchEvent {
    Kill(KillEvent),
    Damage(DamageEvent),
    RoundEnd(RoundEndEvent),
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlayerStats {
    pub player_id: PlayerId,
    pub kpr: f64,
    pub dpr: f64,
    pub kast: f64,
    pub impact: f64,
    pub adr: f64,
    pub rounds: u32,
    pub deaths: u32,
    pub traded_deaths: u32,
    pub opening_kills: u32,
    pub opening_deaths: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct NormalizedPlayerStats {
    pub player_id: PlayerId,
    pub kpr: f64,
    pub dpr: f64,
    pub kast: f64,
    pub impact: f64,
    pub adr: f64,
}

pub fn compute_player_stats(events: &[MatchEvent]) -> Vec<PlayerStats> {
    let kills: Vec<KillEvent> = events
        .iter()
        .filter_map(|e| match e {
            MatchEvent::Kill(k) => Some(*k),
            _ => None,
        })
        .collect();

    let damages: Vec<DamageEvent> = events
        .iter()
        .filter_map(|e| match e {
            MatchEvent::Damage(d) => Some(*d),
            _ => None,
        })
        .collect();

    let damages = without_overkill(&damages);

    let total_rounds = events
        .iter()
        .filter_map(|e| match e {
            MatchEvent::RoundEnd(r) => Some(r.round),
            _ => None,
        })
        .max()
        .unwrap_or(0);

    if total_rounds == 0 {
        return vec![];
    }

    let openings = opening_duels(&kills);

    let mut roster: std::collections::BTreeSet<PlayerId> = std::collections::BTreeSet::new();
    for k in &kills {
        if let Some(attacker_id) = k.attacker_id {
            roster.insert(attacker_id);
        }
        if let Some(assister_id) = k.assister_id {
            roster.insert(assister_id);
        }
        roster.insert(k.victim_id);
    }
    for d in &damages {
        roster.insert(d.attacker_id);
        roster.insert(d.victim_id);
    }

    roster
        .into_iter()
        .map(|player_id| PlayerStats {
            player_id,
            kpr: kills_per_round(&kills, player_id, total_rounds),
            dpr: deaths_per_round(&kills, player_id, total_rounds),
            kast: kast_percentage(&kills, player_id, total_rounds),
            impact: impact_score(&kills, player_id, total_rounds),
            adr: average_damage_per_round(&damages, player_id, total_rounds),
            rounds: total_rounds,
            deaths: kills.iter().filter(|k| k.victim_id == player_id).count() as u32,
            traded_deaths: traded_deaths(&kills, player_id),
            opening_kills: openings.iter().filter(|k| k.attacker_id == Some(player_id)).count() as u32,
            opening_deaths: openings.iter().filter(|k| k.victim_id == player_id).count() as u32,
        })
        .collect()
}

fn kills_per_round(kills: &[KillEvent], player_id: PlayerId, total_rounds: u32) -> f64 {
    let count = kills.iter().filter(|k| k.attacker_id == Some(player_id)).count();
    count as f64 / total_rounds as f64
}

fn deaths_per_round(kills: &[KillEvent], player_id: PlayerId, total_rounds: u32) -> f64 {
    let count = kills.iter().filter(|k| k.victim_id == player_id).count();
    count as f64 / total_rounds as f64
}

fn kast_percentage(kills: &[KillEvent], player_id: PlayerId, total_rounds: u32) -> f64 {
    let mut positive_rounds = 0u32;

    for round in 1..=total_rounds {
        let round_kills: Vec<&KillEvent> = kills.iter().filter(|k| k.round == round).collect();

        let got_kill = round_kills.iter().any(|k| k.attacker_id == Some(player_id));
        let got_assist = round_kills.iter().any(|k| k.assister_id == Some(player_id));
        let death = round_kills.iter().find(|k| k.victim_id == player_id);
        let survived = death.is_none();
        let traded = was_traded(&round_kills, death);

        if got_kill || got_assist || survived || traded {
            positive_rounds += 1;
        }
    }

    positive_rounds as f64 / total_rounds as f64 * 100.0
}

fn traded_deaths(kills: &[KillEvent], player_id: PlayerId) -> u32 {
    kills
        .iter()
        .filter(|death| death.victim_id == player_id)
        .filter(|death| {
            let round_kills: Vec<&KillEvent> = kills.iter().filter(|k| k.round == death.round).collect();
            was_traded(&round_kills, Some(death))
        })
        .count() as u32
}

/// The first kill of each round between opposing players. Expects kills in
/// chronological order.
fn opening_duels(kills: &[KillEvent]) -> Vec<KillEvent> {
    let mut first_by_round: std::collections::BTreeMap<u32, KillEvent> = std::collections::BTreeMap::new();
    for kill in kills {
        if kill.attacker_id.is_some() && !is_teamkill(kill.attacker_team, kill.victim_team) {
            first_by_round.entry(kill.round).or_insert(*kill);
        }
    }
    first_by_round.into_values().collect()
}

fn was_traded(round_kills: &[&KillEvent], death: Option<&&KillEvent>) -> bool {
    let death_event = match death {
        Some(event) => event,
        None => return false,
    };
    let killer_id = match death_event.attacker_id {
        Some(id) => id,
        None => return false,
    };
    let victim_team = match death_event.victim_team {
        Some(team) => team,
        None => return false,
    };
    round_kills
        .iter()
        .any(|k| {
            k.victim_id == killer_id
                && k.attacker_team == Some(victim_team)
                && (0..=TRADE_WINDOW_TICKS).contains(&(k.tick - death_event.tick))
        })
}

/// Caps each hit to the health the victim had left: the game reports the
/// weapon's raw damage, so a headshot on a wounded player can exceed 400.
/// Expects damages in chronological order.
fn without_overkill(damages: &[DamageEvent]) -> Vec<DamageEvent> {
    let mut health: std::collections::HashMap<(u32, PlayerId), u32> = std::collections::HashMap::new();
    damages
        .iter()
        .map(|hit| {
            let left = health.entry((hit.round, hit.victim_id)).or_insert(FULL_HEALTH);
            let damage = hit.damage.min(*left);
            *left -= damage;
            DamageEvent { damage, ..*hit }
        })
        .collect()
}

fn impact_score(kills: &[KillEvent], player_id: PlayerId, total_rounds: u32) -> f64 {
    let mut kills_by_round: std::collections::BTreeMap<u32, u32> = std::collections::BTreeMap::new();
    for k in kills {
        if k.attacker_id == Some(player_id) {
            *kills_by_round.entry(k.round).or_insert(0) += 1;
        }
    }
    let total_weight: u32 = kills_by_round.values().map(|count| multi_kill_weight(*count)).sum();
    total_weight as f64 / total_rounds as f64
}

fn multi_kill_weight(kills_in_round: u32) -> u32 {
    kills_in_round * (kills_in_round + 1) / 2
}

fn average_damage_per_round(damages: &[DamageEvent], player_id: PlayerId, total_rounds: u32) -> f64 {
    let total_damage: u32 = damages
        .iter()
        .filter(|d| d.attacker_id == player_id && !is_teamkill(d.attacker_team, d.victim_team))
        .map(|d| d.damage)
        .sum();
    total_damage as f64 / total_rounds as f64
}

fn is_teamkill(attacker_team: Option<u8>, victim_team: Option<u8>) -> bool {
    matches!((attacker_team, victim_team), (Some(a), Some(v)) if a == v)
}

pub fn normalize_player_stats(stats: &[PlayerStats]) -> Vec<NormalizedPlayerStats> {
    let kpr = min_max_normalize(stats.iter().map(|s| s.kpr));
    let dpr = min_max_normalize(stats.iter().map(|s| s.dpr));
    let impact = min_max_normalize(stats.iter().map(|s| s.impact));
    let adr = min_max_normalize(stats.iter().map(|s| s.adr));

    stats
        .iter()
        .enumerate()
        .map(|(i, s)| NormalizedPlayerStats {
            player_id: s.player_id,
            kpr: kpr[i],
            dpr: dpr[i],
            kast: (s.kast / 100.0).clamp(0.0, 1.0),
            impact: impact[i],
            adr: adr[i],
        })
        .collect()
}

fn min_max_normalize(values: impl Iterator<Item = f64>) -> Vec<f64> {
    let values: Vec<f64> = values.collect();
    let min = values.iter().cloned().fold(f64::INFINITY, f64::min);
    let max = values.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
    let range = max - min;

    values
        .iter()
        .map(|v| if range == 0.0 { 0.5 } else { (v - min) / range })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEAM_A: u8 = 2;
    const TEAM_B: u8 = 3;

    #[test]
    fn kpr_and_dpr_are_counted_per_round() {
        let p1: PlayerId = 1;
        let p2: PlayerId = 2;

        let events = vec![
            MatchEvent::Kill(KillEvent {
                round: 1,
                tick: 0,
                attacker_id: Some(p1),
                attacker_team: Some(TEAM_A),
                victim_id: p2,
                victim_team: Some(TEAM_B),
                assister_id: None,
            }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
            MatchEvent::Kill(KillEvent {
                round: 2,
                tick: 0,
                attacker_id: Some(p2),
                attacker_team: Some(TEAM_B),
                victim_id: p1,
                victim_team: Some(TEAM_A),
                assister_id: None,
            }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 2 }),
        ];

        let stats = compute_player_stats(&events);
        let p1_stats = stats.iter().find(|s| s.player_id == p1).unwrap();
        let p2_stats = stats.iter().find(|s| s.player_id == p2).unwrap();

        assert_eq!(p1_stats.kpr, 0.5);
        assert_eq!(p1_stats.dpr, 0.5);
        assert_eq!(p2_stats.kpr, 0.5);
        assert_eq!(p2_stats.dpr, 0.5);
    }

    #[test]
    fn kast_counts_kill_assist_survive_and_trade() {
        let p1: PlayerId = 1;
        let p2: PlayerId = 2;
        let p3: PlayerId = 3;

        let events = vec![
            MatchEvent::Kill(KillEvent {
                round: 1,
                tick: 0,
                attacker_id: Some(p1),
                attacker_team: Some(TEAM_A),
                victim_id: p2,
                victim_team: Some(TEAM_B),
                assister_id: None,
            }),
            MatchEvent::Kill(KillEvent {
                round: 1,
                tick: 0,
                attacker_id: Some(p3),
                attacker_team: Some(TEAM_B),
                victim_id: p1,
                victim_team: Some(TEAM_A),
                assister_id: None,
            }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
        ];

        let stats = compute_player_stats(&events);
        let p2_stats = stats.iter().find(|s| s.player_id == p2).unwrap();
        let p3_stats = stats.iter().find(|s| s.player_id == p3).unwrap();

        assert_eq!(p2_stats.kast, 100.0);
        assert_eq!(p3_stats.kast, 100.0);
    }

    #[test]
    fn impact_rewards_multi_kill_rounds() {
        let p1: PlayerId = 1;
        let p2: PlayerId = 2;
        let p3: PlayerId = 3;

        let events = vec![
            MatchEvent::Kill(KillEvent {
                round: 1,
                tick: 0,
                attacker_id: Some(p1),
                attacker_team: Some(TEAM_A),
                victim_id: p2,
                victim_team: Some(TEAM_B),
                assister_id: None,
            }),
            MatchEvent::Kill(KillEvent {
                round: 1,
                tick: 0,
                attacker_id: Some(p1),
                attacker_team: Some(TEAM_A),
                victim_id: p3,
                victim_team: Some(TEAM_B),
                assister_id: None,
            }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 2 }),
        ];

        let stats = compute_player_stats(&events);
        let p1_stats = stats.iter().find(|s| s.player_id == p1).unwrap();

        assert_eq!(p1_stats.impact, 1.5);
    }

    #[test]
    fn adr_excludes_team_damage() {
        let p1: PlayerId = 1;
        let p2: PlayerId = 2;
        let p3: PlayerId = 3;

        let events = vec![
            MatchEvent::Damage(DamageEvent {
                round: 1,
                attacker_id: p1,
                attacker_team: Some(TEAM_A),
                victim_id: p2,
                victim_team: Some(TEAM_B),
                damage: 40,
            }),
            MatchEvent::Damage(DamageEvent {
                round: 1,
                attacker_id: p1,
                attacker_team: Some(TEAM_A),
                victim_id: p3,
                victim_team: Some(TEAM_A),
                damage: 20,
            }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 2 }),
        ];

        let stats = compute_player_stats(&events);
        let p1_stats = stats.iter().find(|s| s.player_id == p1).unwrap();

        assert_eq!(p1_stats.adr, 20.0);
    }

    #[test]
    fn kill_and_damage_events_with_unknown_team_still_count_towards_roster_and_kpr() {
        let p1: PlayerId = 1;
        let p2: PlayerId = 2;

        let events = vec![
            MatchEvent::Kill(KillEvent {
                round: 1,
                tick: 0,
                attacker_id: Some(p1),
                attacker_team: None,
                victim_id: p2,
                victim_team: None,
                assister_id: None,
            }),
            MatchEvent::Damage(DamageEvent {
                round: 1,
                attacker_id: p1,
                attacker_team: None,
                victim_id: p2,
                victim_team: None,
                damage: 30,
            }),
            MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
        ];

        let stats = compute_player_stats(&events);
        let p1_stats = stats.iter().find(|s| s.player_id == p1).unwrap();

        assert_eq!(p1_stats.kpr, 1.0);
        assert_eq!(p1_stats.adr, 30.0);
    }

    #[test]
    fn normalize_scales_metrics_between_zero_and_one() {
        let stats = vec![
            PlayerStats { player_id: 1, kpr: 0.5, dpr: 0.5, kast: 50.0, impact: 1.0, adr: 60.0, ..Default::default() },
            PlayerStats { player_id: 2, kpr: 1.0, dpr: 0.2, kast: 80.0, impact: 2.0, adr: 90.0, ..Default::default() },
        ];

        let normalized = normalize_player_stats(&stats);

        assert_eq!(normalized[0].kpr, 0.0);
        assert_eq!(normalized[1].kpr, 1.0);
        assert_eq!(normalized[0].kast, 0.5);
        assert_eq!(normalized[1].kast, 0.8);
    }

    #[test]
    fn opening_duels_and_traded_deaths_are_counted() {
        let kill = |round, attacker_id, attacker_team, victim_id, victim_team| {
            MatchEvent::Kill(KillEvent {
                round,
                tick: 0,
                attacker_id: Some(attacker_id),
                attacker_team: Some(attacker_team),
                victim_id,
                victim_team: Some(victim_team),
                assister_id: None,
            })
        };
        let events = vec![
            // Round 1: 1 opens on 11, then dies to 12 and is traded by 2.
            kill(1, 1, TEAM_A, 11, TEAM_B),
            kill(1, 12, TEAM_B, 1, TEAM_A),
            kill(1, 2, TEAM_A, 12, TEAM_B),
            MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
            // Round 2: a teamkill is not an opening duel, and 1 dies untraded.
            kill(2, 2, TEAM_A, 3, TEAM_A),
            kill(2, 12, TEAM_B, 1, TEAM_A),
            MatchEvent::RoundEnd(RoundEndEvent { round: 2 }),
        ];

        let stats = compute_player_stats(&events);
        let player = stats.iter().find(|s| s.player_id == 1).unwrap();

        assert_eq!(player.rounds, 2);
        assert_eq!(player.deaths, 2);
        assert_eq!(player.traded_deaths, 1);
        assert_eq!(player.opening_kills, 1);
        assert_eq!(player.opening_deaths, 1);
    }

    #[test]
    fn late_revenge_is_not_a_trade() {
        let kill = |tick, attacker_id, attacker_team, victim_id, victim_team| {
            MatchEvent::Kill(KillEvent {
                round: 1,
                tick,
                attacker_id: Some(attacker_id),
                attacker_team: Some(attacker_team),
                victim_id,
                victim_team: Some(victim_team),
                assister_id: None,
            })
        };
        let stats_when_avenged_at = |tick| {
            let events = [
                kill(1000, 11, TEAM_B, 1, TEAM_A),
                kill(tick, 2, TEAM_A, 11, TEAM_B),
                MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
            ];
            compute_player_stats(&events).into_iter().find(|s| s.player_id == 1).unwrap()
        };

        let traded = stats_when_avenged_at(1000 + TRADE_WINDOW_TICKS);
        assert_eq!((traded.traded_deaths, traded.kast), (1, 100.0));

        let too_late = stats_when_avenged_at(1001 + TRADE_WINDOW_TICKS);
        assert_eq!((too_late.traded_deaths, too_late.kast), (0, 0.0));
    }

    #[test]
    fn damage_is_capped_to_the_health_left() {
        let hit = |round, damage| {
            MatchEvent::Damage(DamageEvent {
                round,
                attacker_id: 1,
                attacker_team: Some(TEAM_A),
                victim_id: 11,
                victim_team: Some(TEAM_B),
                damage,
            })
        };
        let events = [
            hit(1, 30),
            hit(1, 448),
            MatchEvent::RoundEnd(RoundEndEvent { round: 1 }),
            hit(2, 60),
            MatchEvent::RoundEnd(RoundEndEvent { round: 2 }),
        ];

        let stats = compute_player_stats(&events);
        assert_eq!(stats.iter().find(|s| s.player_id == 1).unwrap().adr, 80.0);
    }

    #[test]
    fn no_rounds_produces_no_stats() {
        let events: Vec<MatchEvent> = vec![];
        assert_eq!(compute_player_stats(&events), vec![]);
    }
}
