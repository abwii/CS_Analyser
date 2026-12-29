import type { DemoReplay, RoundReference, Side } from '../types'
import { roundStateAt } from './replay'
import type { GrenadeState, PlayerState, RoundReplay } from './replay'

/** More rounds than this would only hide each other. */
export const MAX_OVERLAID = 40

/** Above this many, dots cover the map: the density says more. */
export const READABLE_ROUNDS = 20

export interface OverlayRound {
  demoId: string
  round: number
  side: Side
}

/** Address of the page that shows several rounds together. The latest ones when there are too many. */
export function overlayPath(rounds: Pick<RoundReference, 'demoId' | 'round' | 'side' | 'playedAt'>[], title: string, seconds?: number): string {
  const kept = [...rounds].sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, MAX_OVERLAID)
  const query = new URLSearchParams({ rounds: kept.map(({ demoId, round, side }) => `${demoId}.${round}.${side}`).join(' '), title })
  if (seconds !== undefined) {
    query.set('t', String(Math.max(0, Math.round(seconds))))
  }
  return `/overlay?${query}`
}

/** The rounds an address names. What is not a round is left out. */
export function parseOverlay(value: string): OverlayRound[] {
  return value.split(' ').flatMap((item) => {
    const match = /^(\d+)\.(\d+)\.(t|ct)$/.exec(item)
    return match ? [{ demoId: match[1], round: Number(match[2]), side: match[3] as Side }] : []
  }).slice(0, MAX_OVERLAID)
}

export interface OverlaidRound extends OverlayRound {
  key: string
  demo: DemoReplay
  replay: RoundReplay
}

/** Rounds seen on the same map from the same side, the largest group first. */
export function overlayGroups(rounds: OverlaidRound[]): { key: string; mapName: string; side: Side; rounds: OverlaidRound[] }[] {
  const groups = new Map<string, OverlaidRound[]>()
  for (const round of rounds) {
    const key = `${round.demo.map.name} ${round.side}`
    groups.set(key, [...(groups.get(key) ?? []), round])
  }
  return [...groups]
    .map(([key, members]) => ({ key, mapName: members[0].demo.map.name, side: members[0].side, rounds: members }))
    .sort((a, b) => b.rounds.length - a.rounds.length)
}

export interface OverlayPoint extends PlayerState {
  round: OverlaidRound
}

/** The living players of the side, and its grenades, in every round at the same instant. */
export function overlayAt(rounds: OverlaidRound[], seconds: number): { points: OverlayPoint[]; grenades: GrenadeState[] } {
  const points: OverlayPoint[] = []
  const grenades: GrenadeState[] = []
  for (const round of rounds) {
    // A round that is over shows nothing, rather than players standing still.
    if (seconds > round.replay.endSeconds) {
      continue
    }
    const state = roundStateAt(round.replay, seconds)
    points.push(...state.players.filter((player) => player.alive && player.side === round.side).map((player) => ({ ...player, round })))
    grenades.push(...state.grenades.filter((grenade) => grenade.side === round.side))
  }
  return { points, grenades }
}

export interface OverlayPlayer {
  steamid: string
  name: string
  rounds: number
}

/** Players of the side, those of the most rounds first. Their place gives them a colour and a number. */
export function overlayPlayers(rounds: OverlaidRound[]): OverlayPlayer[] {
  const players = new Map<string, OverlayPlayer>()
  for (const { demo, replay, side } of rounds) {
    for (const { steamid } of replay.players.filter((player) => player.side === side)) {
      const known = players.get(steamid) ?? { steamid, name: demo.players.find((player) => player.steamid === steamid)?.name ?? steamid, rounds: 0 }
      players.set(steamid, { ...known, rounds: known.rounds + 1 })
    }
  }
  return [...players.values()].sort((a, b) => b.rounds - a.rounds || a.name.localeCompare(b.name))
}
