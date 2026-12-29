import type { VetoActionType, VetoState } from '../types'

/** What became of a map. */
export type MapOutcome =
  | { kind: 'open' }
  | { kind: 'banned'; team: string }
  | { kind: 'picked'; team: string; order: number }
  | { kind: 'decider'; order: number }

const PAST: Record<VetoActionType, string> = { ban: 'Banned', pick: 'Picked' }

export function mapOutcome(state: VetoState, map: string): MapOutcome {
  const picks = state.history.filter((entry) => entry.action === 'pick')
  if (state.completed && state.deciderMap === map) {
    return { kind: 'decider', order: picks.length + 1 }
  }
  const entry = state.history.find((item) => item.map === map)
  if (!entry) {
    return { kind: 'open' }
  }
  return entry.action === 'ban' ? { kind: 'banned', team: entry.team } : { kind: 'picked', team: entry.team, order: picks.indexOf(entry) + 1 }
}

export function outcomeText(outcome: MapOutcome, format: VetoState['format']): string {
  switch (outcome.kind) {
    case 'open':
      return ''
    case 'banned':
      return `${PAST.ban} by ${outcome.team}`
    case 'picked':
      return `Map ${outcome.order}, ${PAST.pick.toLowerCase()} by ${outcome.team}`
    case 'decider':
      return format === 'BO1' ? 'Map to play' : `Map ${outcome.order}, decider`
  }
}

/** Maps to play in order, once the veto is over. */
export function mapsToPlay(state: VetoState): string[] {
  const picks = state.history.filter((entry) => entry.action === 'pick').map((entry) => entry.map)
  return state.deciderMap ? [...picks, state.deciderMap] : picks
}
