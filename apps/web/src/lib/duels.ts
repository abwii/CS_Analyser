import type { Duel, DuelReport, Side } from '../types'
import { replayPath } from './replay'
import { weaponClass } from './weapons'

/** How long before a duel its replay starts. */
const LEAD_SECONDS = 5

export interface DuelFilters {
  player: string
  side: Side | ''
  /** A weapon, a class of weapons such as "class:rifle", or empty. */
  weapon: string
  result: '' | 'won' | 'lost'
  first: boolean
}

export const ANY_DUEL: DuelFilters = { player: '', side: '', weapon: '', result: '', first: false }

export function filterDuels({ duels, rounds }: Pick<DuelReport, 'duels' | 'rounds'>, filters: DuelFilters): Duel[] {
  const { player, side, weapon, result, first } = filters
  return duels.filter(
    (duel) =>
      (!player || duel.player === player) &&
      (!side || rounds[duel.round].side === side) &&
      (!weapon || (weapon.startsWith('class:') ? weaponClass(duel.weapon) === weapon.slice(6) : duel.weapon === weapon)) &&
      (!result || duel.won === (result === 'won')) &&
      (!first || duel.first),
  )
}

export interface DuelZone {
  callout: string
  duels: Duel[]
  won: number
  /** Null when there are too few duels to conclude. */
  percent: number | null
  /** Where most of them were, to write the figure on the map. */
  x: number
  y: number
  z: number
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

/** Duels by where the player of the team stood, the busiest zones first. */
export function duelZones(duels: Duel[], minSample: number): DuelZone[] {
  const zones = new Map<string, Duel[]>()
  for (const duel of duels) {
    zones.set(duel.callout, [...(zones.get(duel.callout) ?? []), duel])
  }
  return [...zones]
    .map(([callout, found]) => {
      const won = found.filter((duel) => duel.won).length
      return {
        callout,
        duels: found,
        won,
        percent: found.length >= minSample ? Math.round((won / found.length) * 100) : null,
        x: middle(found.map((duel) => duel.at.x)),
        y: middle(found.map((duel) => duel.at.y)),
        z: middle(found.map((duel) => duel.at.z)),
      }
    })
    .sort((a, b) => b.duels.length - a.duels.length || a.callout.localeCompare(b.callout))
}

export type Balance = 'good' | 'bad' | 'even'

/** Whether a zone is won or lost. Close to one in two says nothing. */
export function balanceOf(percent: number | null): Balance {
  if (percent === null || (percent > 40 && percent < 60)) {
    return 'even'
  }
  return percent >= 60 ? 'good' : 'bad'
}

/** Players with a duel, those with the most first. */
export function duelPlayers(duels: Duel[]): { player: string; duels: number }[] {
  const counts = new Map<string, number>()
  for (const { player } of duels) {
    counts.set(player, (counts.get(player) ?? 0) + 1)
  }
  return [...counts].map(([player, count]) => ({ player, duels: count })).sort((a, b) => b.duels - a.duels)
}

/** The replay, a little before the duel. */
export function duelReplay({ rounds }: Pick<DuelReport, 'rounds'>, duel: Duel): string {
  const { demoId, round } = rounds[duel.round]
  return replayPath(demoId, round, duel.seconds - LEAD_SECONDS)
}
