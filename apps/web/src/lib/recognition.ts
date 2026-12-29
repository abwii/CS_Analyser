import type { RecognisedRound, StratCheckpoint, StratReason } from '../types'
import { GRENADE_LABELS, formatCallout, formatClock } from './rounds'
import { formatRounds } from './rounds'
import { tr, trCount } from './i18n'

/** What can be said at this instant: later in the round, more is known. */
export function checkpointAt(round: RecognisedRound, seconds: number, end: number): StratCheckpoint | null {
  const reached = round.checkpoints.filter((checkpoint) => Math.min(checkpoint.seconds, Math.floor(end)) <= seconds)
  return reached[reached.length - 1] ?? null
}

export function describeReason(reason: StratReason): string {
  const zone = formatCallout(reason.zone)
  if (reason.kind === 'zone') {
    return trCount(reason.players, '1 player around {zone}', '{count} players around {zone}', { zone })
  }
  const what = reason.kind === 'fight' ? tr('Duel at {zone}', { zone }) : tr('{grenade} on {zone}', { grenade: GRENADE_LABELS[reason.kind], zone })
  const [here, there] = [formatClock(reason.seconds), formatClock(reason.otherSeconds)]
  return here === there ? tr('{what} at {here}', { what, here }) : tr('{what} at {here}, {there} in the book', { what, here, there })
}

/** How often the application is right, in words. Empty while nobody checked a round. */
export function describeAccuracy({ checked, named, right }: { checked: number; named: number; right: number }): string {
  if (checked === 0) {
    return ''
  }
  const rounds = tr('{rounds} checked by your team', { rounds: formatRounds(checked) })
  if (named === 0) {
    return tr('On {rounds}, it preferred not to name any strat.', { rounds })
  }
  const share = named >= 10 ? tr(', right {percent}% of the time', { percent: Math.round((100 * right) / named) }) : ''
  return tr('On {rounds}, it named {named} and got {right} right{share}.', { rounds, named, right, share })
}
