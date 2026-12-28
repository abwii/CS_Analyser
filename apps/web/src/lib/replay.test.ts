import { describe, expect, it } from 'vitest'
import { decodeRound, mixAngles, replayPath, restoreSeries, roundStateAt } from './replay'
import type { RoundReplayFile } from '../types'

const still = [0, 0, 0, 0, 0]

function file(changes: Partial<RoundReplayFile> = {}): RoundReplayFile {
  return {
    round: 1,
    framesPerSecond: 2,
    frameCount: 61,
    weapons: ['AK-47', 'Knife'],
    players: [
      { steamid: '1', side: 't', from: 0, x: [100, 10, 10, 10, 10], y: still, z: still, yaw: [350, 20, 0, 0, 0], health: [100, -40, 0, 0, 0], weapon: [0, 1, 0, 0, 0] },
      { steamid: '2', side: 'ct', from: 0, x: [500, 0, 0], y: [0, 0, 0], z: [0, 0, 0], yaw: [0, 0, 0], health: [100, 0, 0], weapon: [0, 0, 0] },
    ],
    kills: [{ seconds: 1.2, attacker: '1', victim: '2', assister: null, flashAssist: false, weapon: 'ak47', headshot: true }],
    grenades: [],
    bomb: [],
    ...changes,
  }
}

const at = (seconds: number, changes: Partial<RoundReplayFile> = {}) => roundStateAt(decodeRound(file(changes)), seconds)

describe('restoreSeries', () => {
  it('adds the differences up', () => {
    expect(restoreSeries([10, -2, 0, 5])).toEqual([10, 8, 8, 13])
  })
})

describe('mixAngles', () => {
  it('turns the short way around', () => {
    expect(mixAngles(350, 370, 0.5)).toBe(360)
    expect(mixAngles(10, 350, 0.5)).toBe(0)
    expect(mixAngles(-170, 170, 0.5)).toBe(-180)
  })
})

describe('roundStateAt', () => {
  it('moves players between two frames', () => {
    const [player] = at(0.25).players
    expect(player).toMatchObject({ x: 105, yaw: 360, health: 100, weapon: 'AK-47', alive: true })
    expect(at(0.5).players[0]).toMatchObject({ x: 110, health: 60, weapon: 'Knife' })
    // Past the last known frame, they stay there.
    expect(at(20).players[0].x).toBe(140)
  })

  it('leaves a victim where they died', () => {
    expect(at(1.1).players[1].alive).toBe(true)
    expect(at(1.3).players[1]).toMatchObject({ alive: false, health: 0, x: 500 })
  })

  it('follows a grenade from the throw to the end of its effect', () => {
    const grenades: RoundReplayFile['grenades'] = [
      {
        kind: 'smoke',
        thrower: '1',
        side: 't',
        thrown: { seconds: 1, x: 0, y: 0, z: 0 },
        landed: { seconds: 2, x: 30, y: 0, z: 0 },
        endedSeconds: 22,
        path: { from: 2, x: [0, 20, 10], y: [0, 0, 0], z: [0, 0, 0] },
        blinds: [],
      },
    ]
    expect(at(0.9, { grenades }).grenades).toEqual([])
    expect(at(1.25, { grenades }).grenades[0]).toMatchObject({ state: 'flying', x: 10 })
    expect(at(12, { grenades }).grenades[0]).toMatchObject({ state: 'active', x: 30, left: 0.5 })
    expect(at(22, { grenades }).grenades).toEqual([])
  })

  it('tells who a flash blinds, and for how long', () => {
    const grenades: RoundReplayFile['grenades'] = [
      {
        kind: 'flash',
        thrower: '2',
        side: 'ct',
        thrown: null,
        landed: { seconds: 1, x: 0, y: 0, z: 0 },
        endedSeconds: null,
        path: null,
        blinds: [{ steamid: '1', seconds: 2 }],
      },
    ]
    expect(at(0.9, { grenades }).players[0].blinded).toBe(false)
    expect(at(2.9, { grenades }).players[0].blinded).toBe(true)
    expect(at(3, { grenades }).players[0].blinded).toBe(false)
    expect(at(2.9, { grenades }).grenades).toEqual([])
  })

  it('keeps the bomb with its carrier until it is planted', () => {
    const bomb: RoundReplayFile['bomb'] = [
      { seconds: 0, state: 'carried', steamid: '1', position: null },
      { seconds: 10, state: 'planted', steamid: '1', position: [7, 8, 9] },
    ]
    expect(at(0.5, { bomb }).bomb).toMatchObject({ state: 'carried', x: 110, carrier: '1', secondsLeft: null })
    expect(at(15, { bomb }).bomb).toMatchObject({ state: 'planted', x: 7, z: 9, carrier: null, secondsLeft: 35 })
    expect(at(15).bomb).toBeNull()
  })
})

describe('replayPath', () => {
  it('points to a round or an instant', () => {
    expect(replayPath('4', 12)).toBe('/demos/4/replay?round=12')
    expect(replayPath('4', 12, 31.26)).toBe('/demos/4/replay?round=12&t=31.3')
    expect(replayPath('4', 12, -2)).toBe('/demos/4/replay?round=12&t=0')
  })
})
