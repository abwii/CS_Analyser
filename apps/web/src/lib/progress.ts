import type { Goal, HabitRule, Statistic, TeamMeasureId, Trend } from '../types'
import { MEASURES } from './teamwork'
import { percent, tr } from './i18n'
import { formatMatches } from './rounds'

const PLAYER_LABELS: Record<HabitRule, string> = {
  kast: tr('Rounds with an impact'),
  damage: tr('Damage per round'),
  survival: tr('Deaths per round'),
  trades: tr('Own deaths traded'),
  openings: tr('Opening duels won'),
  setups: tr('Same CT position'),
  flashes: tr('Enemies blinded per flash'),
  flash_kills: tr('Flashes followed by a kill'),
  team_flashes: tr('Teammates blinded per flash'),
  utility_damage: tr('Grenade damage per round'),
  unused_utility: tr('Grenades left at death'),
  buys: tr('Buys out of step'),
  stopping: tr('Stopped before shooting'),
}

export function statisticLabel(id: string, ofPlayer: boolean): string {
  return ofPlayer ? PLAYER_LABELS[id as HabitRule] : MEASURES[id as TeamMeasureId].label
}

export function formatStatistic(value: number, unit: string): string {
  if (unit === '%') {
    return percent(value)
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
    return tr('No match yet.')
  }
  const now = formatStatistic(trend.now, unit)
  if (trend.before === null) {
    return tr('{now}, nothing before to compare with.', { now })
  }
  const values = tr('{now} over {matches}, {before} over the {beforeMatches} before', { now, matches: formatMatches(trend.nowMatches), before: formatStatistic(trend.before, unit), beforeMatches: trend.beforeMatches })
  switch (trend.change) {
    case 'better':
      return tr('Better: {values}.', { values })
    case 'worse':
      return tr('Worse: {values}.', { values })
    case 'unclear':
      return tr('{values}. Luck could explain the gap.', { values })
    case 'too_few':
      return tr('{values}. Too few matches to conclude.', { values })
  }
}

export const GOAL_STATES: Record<Goal['state'], string> = {
  waiting: tr('Waiting for matches'),
  in_progress: tr('Not there yet'),
  reached: tr('Reached'),
  missed: tr('Missed'),
}

/** Statistics with something to show, those that changed for sure first. */
export function sortStatistics(statistics: Statistic[]): Statistic[] {
  const rank = ({ official, practice }: Statistic) => {
    const changes = [official.change, practice.change]
    return changes.includes('worse') ? 0 : changes.includes('better') ? 1 : 2
  }
  return statistics.filter((statistic) => statistic.points.length > 0).sort((a, b) => rank(a) - rank(b))
}
