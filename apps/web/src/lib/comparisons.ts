import type { MatchComparison } from '../types'
import { GRENADE_LABELS, SIDE_LABELS, formatCallout, formatClock } from './rounds'

/** What two periods, or a match and those before it, are compared on. */
export function describeComparison(comparison: MatchComparison): string {
  switch (comparison.topic) {
    case 'site':
      return `Attacks on ${comparison.site}`
    case 'utility':
      return `${GRENADE_LABELS[comparison.kind]} on ${formatCallout(comparison.zone)} (${SIDE_LABELS[comparison.side]}, ${formatClock(comparison.earliestSeconds)} to ${formatClock(comparison.latestSeconds)})`
    case 'setup':
      return `${comparison.player} starts at ${formatCallout(comparison.zone)}`
    case 'hold':
      return `Someone holds ${formatCallout(comparison.zone)} (CT)`
    case 'awp':
      return `${comparison.player} has the AWP (${SIDE_LABELS[comparison.side]})`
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
