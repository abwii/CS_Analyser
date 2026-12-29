import type { HabitRule } from '../types'

export type MetricId = 'kpr' | 'dpr' | 'kast' | 'impact' | 'adr'

interface MetricHelp {
  label: string
  /** What it measures. */
  help: string
  /** The middle player, and the best quarter, out of 110 players of 11 real matches. */
  usual: string
  good: string
}

export const METRICS: Record<MetricId, MetricHelp> = {
  kpr: { label: 'KPR', help: 'Kills per round', usual: '0.70', good: '0.85 or more' },
  dpr: { label: 'DPR', help: 'Deaths per round', usual: '0.71', good: '0.61 or less' },
  kast: { label: 'KAST', help: 'Rounds with a kill, an assist, a survival or a traded death', usual: '74%', good: '82% or more' },
  impact: { label: 'Impact', help: 'Kills per round, where several in the same round count more', usual: '0.95', good: '1.25 or more' },
  adr: { label: 'ADR', help: 'Damage per round', usual: '75', good: '87 or more' },
}

/** What each habit measures, and the value above or below which it stands out. */
export const HABIT_HELP: Record<HabitRule, string> = {
  kast: 'Rounds with a kill, an assist, a survival or a traded death. Usually 74%, good from 76%.',
  damage: 'Damage dealt per round. Usually 75, good from 85.',
  survival: 'Deaths per round. Usually 0.71, good up to 0.58.',
  trades: 'Deaths where a teammate kills the killer within 5 seconds. Usually 18%, good from 30%.',
  openings: 'First duels of a round won, out of those taken. Usually 50%, good from 60%.',
  setups: 'CT rounds started from the most frequent position. Usually 36%, hard to read up to 35%.',
  flashes: 'Enemies blind for a second or more, per flash. Usually 0.67, good from 0.95.',
  flash_kills: 'Flashes after which a blind enemy is killed. Usually 9%, good from 15%.',
  team_flashes: 'Teammates blind for a second or more, per flash. Usually 0.30, good up to 0.10.',
  utility_damage: 'Damage of HE grenades and molotovs per round. Usually 3, good from 7.',
  unused_utility: 'Value of the grenades still held at death. Usually $320, good up to $200.',
  buys: 'Rounds bought differently from the team. Usually none, to work on from 10%.',
  stopping: 'Rifle bursts whose first bullet leaves standing still. Usually 66%, good from 74%. It takes about five matches to tell.',
}
