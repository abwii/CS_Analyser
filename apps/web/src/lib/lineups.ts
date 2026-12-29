import type { FoundLineup, GrenadeKind, GrenadeLineup, GrenadeTarget, Point3D, Side, StratInput, StratStep, ThrowInfo } from '../types'
import { GRENADE_LABELS, formatCallout } from './rounds'
import { MAX_STEPS } from './strats'
import { tr } from './i18n'

const STYLE_LABELS: Record<ThrowInfo['style'], string> = {
  stand: tr('Standing throw'),
  run: tr('Throw while running'),
  jump: tr('Jump throw'),
  run_jump: tr('Running jump throw'),
}
const BUTTON_LABELS: Record<ThrowInfo['strength'], string> = { '': '', full: tr('left click'), medium: tr('both clicks'), light: tr('right click') }

/** Such as "Jump throw, left click, crouched". */
export function describeThrow(lineup: ThrowInfo): string {
  return [STYLE_LABELS[lineup.style], BUTTON_LABELS[lineup.strength], lineup.crouched && tr('crouched')].filter(Boolean).join(', ')
}

export function consoleCommand({ from, pitch, yaw }: Pick<ThrowInfo, 'pitch' | 'yaw'> & { from: Point3D }): string {
  const text = (value: number) => String(Number(value.toFixed(2)))
  return `setpos ${text(from.x)} ${text(from.y)} ${text(from.z)}; setang ${text(pitch)} ${text(yaw)} 0`
}

/** Such as "Smoke Window from T Spawn". */
export function lineupName(lineup: Pick<GrenadeLineup, 'kind' | 'landedCallout' | 'fromCallout'>): string {
  const from = lineup.fromCallout && tr(' from {place}', { place: formatCallout(lineup.fromCallout) })
  return `${GRENADE_LABELS[lineup.kind]} ${lineup.landedCallout ? formatCallout(lineup.landedCallout) : tr('on an unnamed place')}${from}`
}

export interface GrenadeFilters {
  kind: GrenadeKind | ''
  side: Side | ''
  player: string
  /** Those thrown on the move have no place to stand on. */
  moving: boolean
}

export const ANY_GRENADE: GrenadeFilters = { kind: '', side: '', player: '', moving: false }

/** Targets with the lineups that pass the filters, the most thrown first. */
export function filterTargets(targets: GrenadeTarget[], { kind, side, player, moving }: GrenadeFilters): GrenadeTarget[] {
  return targets
    .filter((target) => !kind || target.kind === kind)
    .map((target) => {
      const lineups = target.lineups.filter(
        (lineup) => (!side || lineup.side === side) && (!player || lineup.players.some((one) => one.playerId === player)) && (moving || lineup.steady),
      )
      return { ...target, lineups, count: lineups.reduce((sum, lineup) => sum + lineup.count, 0) }
    })
    .filter((target) => target.lineups.length > 0)
    .sort((a, b) => b.count - a.count)
}

export function throwersOf(targets: GrenadeTarget[]): { playerId: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const { playerId, count } of targets.flatMap((target) => target.lineups).flatMap((lineup) => lineup.players)) {
    counts.set(playerId, (counts.get(playerId) ?? 0) + count)
  }
  return [...counts].map(([playerId, count]) => ({ playerId, count })).sort((a, b) => b.count - a.count)
}

export function lineupKey(lineup: Pick<FoundLineup, 'demoId' | 'number'>): string {
  return `${lineup.demoId}.${lineup.number}`
}

export function stepOf(lineup: GrenadeLineup, seconds: number): StratStep {
  const { style, strength, crouched, steady, pitch, yaw } = lineup
  return {
    seconds,
    kind: lineup.kind,
    place: lineup.landedCallout || tr('Unnamed place'),
    from: lineup.from,
    to: lineup.landed,
    throw: { style, strength, crouched, steady, pitch, yaw },
  }
}

/** The strat with one more grenade for a role, null when this role is full. */
export function withStep(strat: StratInput, roleIndex: number, step: StratStep): StratInput | null {
  if ((strat.roles[roleIndex]?.steps.length ?? MAX_STEPS) >= MAX_STEPS) {
    return null
  }
  return {
    ...strat,
    roles: strat.roles.map((role, index) =>
      index === roleIndex ? { ...role, steps: [...role.steps, step].sort((a, b) => a.seconds - b.seconds) } : role,
    ),
  }
}
