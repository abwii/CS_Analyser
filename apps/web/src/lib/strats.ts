import type { Strat, StratInput, StratRole, StratStepKind, StratType } from '../types'
import { BUY_LABELS, GRENADE_LABELS, SIDE_LABELS } from './rounds'
import { tr } from './i18n'

export const STRAT_TYPE_LABELS: Record<StratType, string> = {
  default: tr('Default'),
  execute: tr('Execute'),
  split: tr('Split'),
  rush: tr('Rush'),
  fake: tr('Fake'),
  retake: tr('Retake'),
  anti_eco: tr('Anti-eco'),
}

export const STEP_LABELS: Record<StratStepKind, string> = { move: tr('Go to'), ...GRENADE_LABELS }

export const STRAT_PLAYERS = 5
export const MAX_STEPS = 15

export function emptyRole(): StratRole {
  return { name: '', playerId: '', zone: '', task: '', steps: [] }
}

export function emptyStrat(mapName: string): StratInput {
  return {
    mapName,
    side: 't',
    type: 'execute',
    buy: '',
    name: '',
    description: '',
    counter: '',
    roles: Array.from({ length: STRAT_PLAYERS }, emptyRole),
    source: null,
  }
}

/** Such as "T, Execute, Full buy". */
export function describeStrat(strat: StratInput): string {
  return [SIDE_LABELS[strat.side], STRAT_TYPE_LABELS[strat.type], strat.buy && BUY_LABELS[strat.buy]].filter(Boolean).join(', ')
}

/** "1:05" or "65" as seconds, null for anything else. */
export function parseClock(text: string): number | null {
  const match = /^(?:(\d):)?(\d{1,3})$/.exec(text.trim())
  return match ? Number(match[1] ?? 0) * 60 + Number(match[2]) : null
}

export interface SheetLine {
  strat: Strat
  role: StratRole
}

/** What a player has to do in every strat where they have a role. */
export function sheetOf(strats: Strat[], playerId: string): SheetLine[] {
  return strats.flatMap((strat) => {
    const role = strat.roles.find((candidate) => candidate.playerId === playerId)
    return role ? [{ strat, role }] : []
  })
}
