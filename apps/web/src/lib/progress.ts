import type { Goal, HabitRule, Statistic, TeamMeasureId, Trend } from '../types'
import { MEASURES } from './teamwork'

const PLAYER_LABELS: Record<HabitRule, string> = {
  kast: 'Rounds with an impact',
  damage: 'Damage per round',
  survival: 'Deaths per round',
  trades: 'Own deaths traded',
  openings: 'Opening duels won',
  setups: 'Same CT position',
  flashes: 'Enemies blinded per flash',
  flash_kills: 'Flashes followed by a kill',
  team_flashes: 'Teammates blinded per flash',
  utility_damage: 'Grenade damage per round',
  unused_utility: 'Grenades left at death',
  buys: 'Buys out of step',
  stopping: 'Stopped before shooting',
}

export function statisticLabel(id: string, ofPlayer: boolean): string {
  return ofPlayer ? PLAYER_LABELS[id as HabitRule] : MEASURES[id as TeamMeasureId].label
}

export function formatStatistic(value: number, unit: string): string {
  if (unit === '%') {
    return `${Math.round(value)}%`
  }
  if (unit.startsWith('$')) {
    return `$${Math.round(value)}`
  }
  if (value === 0) {
    return '0'
  }
  return value >= 20 ? String(Math.round(value)) : value.toFixed(value >= 3 ? 1 : 2)
}

/** What changed between two periods, in words. */
export function describeTrend(trend: Trend, unit: string): string {
  if (trend.now === null) {
    return 'No match yet.'
  }
  const now = formatStatistic(trend.now, unit)
  if (trend.before === null) {
    return `${now}, nothing before to compare with.`
  }
  const values = `${now} over ${trend.nowMatches} ${trend.nowMatches === 1 ? 'match' : 'matches'}, ${formatStatistic(trend.before, unit)} over the ${trend.beforeMatches} before`
  switch (trend.change) {
    case 'better':
      return `Better: ${values}.`
    case 'worse':
      return `Worse: ${values}.`
    case 'unclear':
      return `${values}. Luck could explain the gap.`
    case 'too_few':
      return `${values}. Too few matches to conclude.`
  }
}

export const GOAL_STATES: Record<Goal['state'], string> = {
  waiting: 'Waiting for matches',
  in_progress: 'Not there yet',
  reached: 'Reached',
  missed: 'Missed',
}

/** Statistics with something to show, those that changed for sure first. */
export function sortStatistics(statistics: Statistic[]): Statistic[] {
  const rank = ({ official, practice }: Statistic) => {
    const changes = [official.change, practice.change]
    return changes.includes('worse') ? 0 : changes.includes('better') ? 1 : 2
  }
  return statistics.filter((statistic) => statistic.points.length > 0).sort((a, b) => rank(a) - rank(b))
}
