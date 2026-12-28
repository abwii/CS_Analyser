import type { GrenadeKind, RoundReplayFile, Side } from '../types'

/** How long a flash or an HE stays visible once it went off. */
const BURST_SECONDS = 0.5

const BOMB_TIMER_SECONDS = 40

export interface Position {
  x: number
  y: number
  z: number
}

interface Track {
  steamid: string
  side: Side
  from: number
  x: number[]
  y: number[]
  z: number[]
  yaw: number[]
  health: number[]
  weapon: number[]
}

interface FlightPath {
  from: number
  x: number[]
  y: number[]
  z: number[]
}

export interface RoundReplay extends Omit<RoundReplayFile, 'players' | 'grenades'> {
  players: Track[]
  grenades: (Omit<RoundReplayFile['grenades'][number], 'path'> & { path: FlightPath | null })[]
  /** Last instant that can be shown. */
  endSeconds: number
}

/** The file holds the difference between a value and the previous one. */
export function restoreSeries(differences: number[]): number[] {
  let value = 0
  return differences.map((difference) => (value += difference))
}

export function decodeRound(file: RoundReplayFile): RoundReplay {
  return {
    ...file,
    endSeconds: (file.frameCount - 1) / file.framesPerSecond,
    players: file.players.map((track) => ({
      ...track,
      x: restoreSeries(track.x),
      y: restoreSeries(track.y),
      z: restoreSeries(track.z),
      yaw: restoreSeries(track.yaw),
      health: restoreSeries(track.health),
      weapon: restoreSeries(track.weapon),
    })),
    grenades: file.grenades.map((grenade) => ({
      ...grenade,
      path: grenade.path && {
        from: grenade.path.from,
        x: restoreSeries(grenade.path.x),
        y: restoreSeries(grenade.path.y),
        z: restoreSeries(grenade.path.z),
      },
    })),
  }
}

export interface PlayerState extends Position {
  steamid: string
  side: Side
  /** In degrees, 0 towards the right of the radar and 90 towards the top. */
  yaw: number
  health: number
  weapon: string
  alive: boolean
  blinded: boolean
}

export interface GrenadeState extends Position {
  kind: GrenadeKind
  side: Side
  thrower: string
  state: 'flying' | 'active'
  /** Where it has been so far. */
  trail: Position[]
  /** From 1 when it goes off to 0 when it is gone. */
  left: number
}

export interface BombState extends Position {
  state: 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded'
  carrier: string | null
  /** Until it explodes, once planted. */
  secondsLeft: number | null
}

export interface RoundState {
  players: PlayerState[]
  grenades: GrenadeState[]
  bomb: BombState | null
}

function mix(a: number, b: number, share: number): number {
  return a + (b - a) * share
}

/** Goes from one angle to another the short way around. */
export function mixAngles(a: number, b: number, share: number): number {
  const turn = ((((b - a) % 360) + 540) % 360) - 180
  return a + turn * share
}

function positionAt(track: FlightPath, frame: number): Position {
  const index = Math.min(Math.max(frame - track.from, 0), track.x.length - 1)
  const before = Math.floor(index)
  const after = Math.min(before + 1, track.x.length - 1)
  const share = index - before
  return {
    x: mix(track.x[before], track.x[after], share),
    y: mix(track.y[before], track.y[after], share),
    z: mix(track.z[before], track.z[after], share),
  }
}

function playerAt(round: RoundReplay, track: Track, seconds: number): PlayerState {
  const frame = seconds * round.framesPerSecond
  const last = track.x.length - 1
  const index = Math.min(Math.max(frame - track.from, 0), last)
  const before = Math.floor(index)
  const after = Math.min(before + 1, last)
  const death = round.kills.find((kill) => kill.victim === track.steamid)
  const alive = !death || seconds < death.seconds
  return {
    ...positionAt(track, frame),
    steamid: track.steamid,
    side: track.side,
    yaw: mixAngles(track.yaw[before], track.yaw[after], index - before),
    health: alive ? track.health[before] : 0,
    weapon: round.weapons[track.weapon[before]] ?? '',
    alive,
    blinded: round.grenades.some(
      ({ landed, blinds }) =>
        landed !== null &&
        landed.seconds <= seconds &&
        blinds.some((blind) => blind.steamid === track.steamid && seconds < landed.seconds + blind.seconds),
    ),
  }
}

function grenadeAt(round: RoundReplay, grenade: RoundReplay['grenades'][number], seconds: number): GrenadeState | null {
  const { kind, side, thrower, thrown, landed, path } = grenade
  const start = thrown?.seconds ?? landed?.seconds ?? Infinity
  if (seconds < start) {
    return null
  }
  if (landed && seconds >= landed.seconds) {
    const end = grenade.endedSeconds ?? landed.seconds + BURST_SECONDS
    if (seconds >= end) {
      return null
    }
    const left = (end - seconds) / (end - landed.seconds)
    return { kind, side, thrower, state: 'active', x: landed.x, y: landed.y, z: landed.z, trail: [], left }
  }
  if (!path) {
    return null
  }
  const frame = seconds * round.framesPerSecond
  // One that never went off is gone at the end of its flight.
  if (!landed && frame > path.from + path.x.length - 1) {
    return null
  }
  const position = positionAt(path, frame)
  const done = Math.min(Math.max(Math.floor(frame - path.from) + 1, 0), path.x.length)
  const trail = path.x.slice(0, done).map((x, index) => ({ x, y: path.y[index], z: path.z[index] }))
  return { kind, side, thrower, state: 'flying', ...position, trail: [...trail, position], left: 1 }
}

function bombAt(round: RoundReplay, players: PlayerState[], seconds: number): BombState | null {
  const event = round.bomb.filter((other) => other.seconds <= seconds).pop()
  if (!event) {
    return null
  }
  const carrier = event.state === 'carried' ? players.find((player) => player.steamid === event.steamid) : undefined
  const [x, y, z] = carrier ? [carrier.x, carrier.y, carrier.z] : (event.position ?? [NaN, NaN, NaN])
  if (Number.isNaN(x)) {
    return null
  }
  return {
    state: event.state,
    x,
    y,
    z,
    carrier: carrier?.steamid ?? null,
    secondsLeft: event.state === 'planted' ? Math.max(0, event.seconds + BOMB_TIMER_SECONDS - seconds) : null,
  }
}

/** Everything to draw at a given instant of the round. */
export function roundStateAt(round: RoundReplay, seconds: number): RoundState {
  const players = round.players.map((track) => playerAt(round, track, seconds))
  return {
    players,
    grenades: round.grenades.flatMap((grenade) => grenadeAt(round, grenade, seconds) ?? []),
    bomb: bombAt(round, players, seconds),
  }
}

/** Address of an instant, a few seconds before what there is to see. */
export function replayPath(demoId: string, round: number, seconds?: number): string {
  const at = seconds === undefined ? '' : `&t=${Math.max(0, Math.round(seconds * 10) / 10)}`
  return `/demos/${demoId}/replay?round=${round}${at}`
}
