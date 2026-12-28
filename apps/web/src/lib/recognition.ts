import type { RecognisedRound, StratCheckpoint, StratReason } from '../types'
import { GRENADE_LABELS, formatCallout, formatClock } from './rounds'

/** What can be said at this instant: later in the round, more is known. */
export function checkpointAt(round: RecognisedRound, seconds: number, end: number): StratCheckpoint | null {
  const reached = round.checkpoints.filter((checkpoint) => Math.min(checkpoint.seconds, Math.floor(end)) <= seconds)
  return reached[reached.length - 1] ?? null
}

export function describeReason(reason: StratReason): string {
  const zone = formatCallout(reason.zone)
  if (reason.kind === 'zone') {
    return `${reason.players} ${reason.players === 1 ? 'player' : 'players'} around ${zone}`
  }
  const what = reason.kind === 'fight' ? `Duel at ${zone}` : `${GRENADE_LABELS[reason.kind]} on ${zone}`
  const [here, there] = [formatClock(reason.seconds), formatClock(reason.otherSeconds)]
  return here === there ? `${what} at ${here}` : `${what} at ${here}, ${there} in the book`
}

/** How often the application is right, in words. Empty while nobody checked a round. */
export function describeAccuracy({ checked, named, right }: { checked: number; named: number; right: number }): string {
  if (checked === 0) {
    return ''
  }
  const rounds = `${checked} ${checked === 1 ? 'round' : 'rounds'} checked by your team`
  if (named === 0) {
    return `On ${rounds}, it preferred not to name any strat.`
  }
  const share = named >= 10 ? `, right ${Math.round((100 * right) / named)}% of the time` : ''
  return `On ${rounds}, it named ${named} and got ${right} right${share}.`
}
