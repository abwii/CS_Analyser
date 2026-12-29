import type { MatchComparison } from '../types'
import { GRENADE_LABELS, SIDE_LABELS, formatCallout, formatClock } from './rounds'
import { tr } from './i18n'

/** What two periods, or a match and those before it, are compared on. */
export function describeComparison(comparison: MatchComparison): string {
  switch (comparison.topic) {
    case 'site':
      return tr('Attacks on {site}', { site: comparison.site })
    case 'utility':
      return tr('{grenade} on {place} ({side}, {time} to {end})', { grenade: GRENADE_LABELS[comparison.kind], place: formatCallout(comparison.zone), side: SIDE_LABELS[comparison.side], time: formatClock(comparison.earliestSeconds), end: formatClock(comparison.latestSeconds) })
    case 'setup':
      return tr('{player} starts at {place}', { player: comparison.player, place: formatCallout(comparison.zone) })
    case 'hold':
      return tr('Someone holds {place} (CT)', { place: formatCallout(comparison.zone) })
    case 'awp':
      return tr('{player} has the AWP ({side})', { player: comparison.player, side: SIDE_LABELS[comparison.side] })
  }
}

/** The moment to watch in the rounds of a comparison, a little before it happens. */
export function comparisonSeconds(comparison: MatchComparison): number | undefined {
  return comparison.topic === 'utility' ? comparison.earliestSeconds - 3 : undefined
}

/** Whether something happens more often than before, from the counts since a percentage may be missing. */
export function isMoreOften({ expected, played }: MatchComparison): boolean {
  return played.rounds.length / Math.max(1, played.of) > expected.rounds.length / Math.max(1, expected.of)
}
