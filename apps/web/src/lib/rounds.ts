import type { Buy, GrenadeKind, Side } from '../types'
import { tr, trCount } from './i18n'

export const SIDE_LABELS: Record<Side, string> = { t: 'T', ct: 'CT' }

export const BUY_LABELS: Record<Buy, string> = {
  pistol: tr('Pistol'),
  eco: tr('Eco'),
  force: tr('Force buy'),
  full: tr('Full buy'),
}

export const GRENADE_LABELS: Record<GrenadeKind, string> = {
  smoke: tr('Smoke'),
  flash: tr('Flash'),
  he: 'HE',
  molotov: tr('Molotov'),
}

/** "TopofMid" and "CTSpawn" are how the game names areas, "Top of Mid" and "CT Spawn" are easier to read. */
export function formatCallout(callout: string): string {
  return callout
    .replace(/([a-z])of(?=[A-Z])/g, '$1 of')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
}

/** Time since the round went live, such as 1:05. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function formatRounds(count: number): string {
  return trCount(count, '{count} round', '{count} rounds')
}

export function formatMatches(count: number): string {
  return trCount(count, '{count} match', '{count} matches')
}

export function formatMapName(mapName: string): string {
  const name = mapName.replace(/^(de|cs)_/, '')
  return name.charAt(0).toUpperCase() + name.slice(1)
}
