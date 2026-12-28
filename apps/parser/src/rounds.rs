use demoparser2::second_pass::game_events::GameEvent;

use crate::demo::field_i64;
use crate::spatial::TICK_RATE;

/// Game rule that must be requested along with the events. On a `round_end` it
/// already includes the round that just ended.
pub const TOTAL_ROUNDS_PLAYED: &str = "total_rounds_played";

/// A round that counts towards the final score.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Round {
    pub number: u32,
    pub start_tick: i32,
    /// End of the freeze time, when players can move.
    pub live_tick: i32,
    pub end_tick: i32,
    /// Last tick that belongs to the round, delay before the next one included.
    pub last_tick: i32,
}

impl Round {
    /// Seconds since the end of the freeze time.
    pub fn seconds_at(&self, tick: i32) -> f64 {
        (tick - self.live_tick) as f64 / TICK_RATE as f64
    }
}

/// The rounds of a match, without the warm-up, the knife round and the rounds
/// thrown away by a restart or a backup restore.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Timeline {
    pub rounds: Vec<Round>,
}

impl Timeline {
    /// The game counts the rounds played, and that count is what the score adds
    /// up to. It goes back to zero when the match starts for real, and to an
    /// earlier round when a backup is restored: a number seen again means that
    /// this round, and every one after it, was played for nothing.
    pub fn from_events(game_events: &[GameEvent]) -> Self {
        let starts = sorted_ticks(game_events, "round_start");
        let freeze_ends = sorted_ticks(game_events, "round_freeze_end");
        let match_end = sorted_ticks(game_events, "cs_win_panel_match").last().copied();

        let mut ends: Vec<(i64, i32)> = game_events
            .iter()
            .filter(|event| event.name == "round_end")
            .filter_map(|event| Some((field_i64(&event.fields, TOTAL_ROUNDS_PLAYED)?, event.tick)))
            .filter(|&(played, _)| played > 0)
            .collect();
        ends.sort_by_key(|&(_, tick)| tick);

        let mut kept: Vec<(i64, i32)> = Vec::new();
        for (played, tick) in ends {
            kept.retain(|&(earlier, _)| earlier < played);
            kept.push((played, tick));
        }

        let mut rounds: Vec<Round> = Vec::new();
        for (number, end_tick) in kept {
            let start_tick = starts.iter().rev().find(|&&start| start < end_tick).copied().unwrap_or(0);
            let live_tick =
                freeze_ends.iter().rev().find(|&&tick| (start_tick..end_tick).contains(&tick)).copied().unwrap_or(start_tick);
            let last_tick = starts
                .iter()
                .find(|&&start| start > end_tick)
                .map(|&next| next - 1)
                .or(match_end.filter(|&tick| tick >= end_tick))
                .unwrap_or(i32::MAX);
            rounds.push(Round { number: number as u32, start_tick, live_tick, end_tick, last_tick });
        }
        Timeline { rounds }
    }

    pub fn round_at(&self, tick: i32) -> Option<&Round> {
        let index = self.rounds.partition_point(|round| round.start_tick <= tick);
        self.rounds[..index].last().filter(|round| tick <= round.last_tick)
    }
}

fn sorted_ticks(game_events: &[GameEvent], name: &str) -> Vec<i32> {
    let mut ticks: Vec<i32> = game_events.iter().filter(|event| event.name == name).map(|event| event.tick).collect();
    ticks.sort_unstable();
    ticks
}

#[cfg(test)]
mod tests {
    use super::*;
    use demoparser2::second_pass::game_events::EventField;
    use demoparser2::second_pass::variants::Variant;

    fn event(name: &str, tick: i32) -> GameEvent {
        GameEvent { name: name.to_string(), fields: vec![], tick }
    }

    fn round_end(tick: i32, played: i32) -> GameEvent {
        let played = EventField { name: TOTAL_ROUNDS_PLAYED.to_string(), data: Some(Variant::I32(played)) };
        GameEvent { name: "round_end".to_string(), fields: vec![played], tick }
    }

    fn end_ticks(timeline: &Timeline) -> Vec<(u32, i32)> {
        timeline.rounds.iter().map(|round| (round.number, round.end_tick)).collect()
    }

    #[test]
    fn warmup_knife_and_restarts_are_left_out() {
        let timeline = Timeline::from_events(&[
            round_end(1, 0), // the demo opens on an empty round
            event("round_start", 10),
            event("round_start", 100),
            round_end(200, 1), // knife
            event("round_start", 300),
            event("round_start", 310),
            event("round_start", 320),
            round_end(400, 1),
            event("round_start", 450),
            round_end(500, 2),
        ]);

        assert_eq!(end_ticks(&timeline), vec![(1, 400), (2, 500)]);
        assert_eq!(timeline.rounds[0].start_tick, 320);
        for tick in [15, 150, 250, 305] {
            assert_eq!(timeline.round_at(tick), None);
        }
    }

    #[test]
    fn a_restored_backup_replaces_the_rounds_played_since() {
        let timeline = Timeline::from_events(&[
            event("round_start", 0),
            round_end(100, 1),
            event("round_start", 110),
            round_end(200, 2),
            event("round_start", 210),
            round_end(300, 3),
            event("round_start", 310),
            round_end(400, 2),
        ]);

        assert_eq!(end_ticks(&timeline), vec![(1, 100), (2, 400)]);
        assert_eq!(timeline.round_at(150), None);
        assert_eq!(timeline.round_at(350).map(|round| round.number), Some(2));
    }

    #[test]
    fn a_round_lasts_until_the_next_one_starts() {
        let timeline = Timeline::from_events(&[
            event("round_start", 0),
            round_end(100, 1),
            event("round_start", 110),
            round_end(200, 2),
            event("cs_win_panel_match", 205),
        ]);

        let number_at = |tick| timeline.round_at(tick).map(|round| round.number);
        assert_eq!(number_at(109), Some(1));
        assert_eq!(number_at(110), Some(2));
        assert_eq!(number_at(205), Some(2));
        assert_eq!(number_at(206), None);
    }

    #[test]
    fn a_round_goes_live_at_the_end_of_its_freeze_time() {
        let timeline = Timeline::from_events(&[
            event("round_start", 0),
            event("round_freeze_end", 40),
            round_end(100, 1),
            event("round_start", 110),
            round_end(200, 2),
        ]);

        let live_ticks: Vec<i32> = timeline.rounds.iter().map(|round| round.live_tick).collect();
        assert_eq!(live_ticks, vec![40, 110]);
    }

    #[test]
    fn no_round_end_means_no_round() {
        let timeline = Timeline::from_events(&[event("round_start", 0)]);
        assert_eq!(timeline, Timeline::default());
        assert_eq!(timeline.round_at(50), None);
    }
}
