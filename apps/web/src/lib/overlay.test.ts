import { describe, expect, it } from 'vitest'
import type { DemoReplay, Side } from '../types'
import { MAX_OVERLAID, overlayAt, overlayGroups, overlayPath, overlayPlayers, parseOverlay } from './overlay'
import type { OverlaidRound } from './overlay'
import type { RoundReplay } from './replay'

const track = (steamid: string, side: Side) => ({ steamid, side, from: 0, x: [0, 10], y: [0, 0], z: [0, 0], yaw: [0, 0], health: [100, 100], weapon: [0, 0] })

function overlaid(demoId: string, mapName: string, side: Side, kills: RoundReplay['kills'] = []): OverlaidRound {
  return {
    demoId,
    round: 1,
    side,
    key: demoId,
    demo: { map: { name: mapName }, players: [{ steamid: 'a', name: 'Ann' }] } as unknown as DemoReplay,
    replay: { round: 1, framesPerSecond: 1, frameCount: 2, weapons: [''], players: [track('a', 't'), track('b', 'ct')], kills, grenades: [], bomb: [], endSeconds: 1 },
  }
}

describe('overlay', () => {
  it('names rounds in the address and reads them back', () => {
    const path = overlayPath(
      [
        { demoId: '3', round: 12, side: 't', playedAt: '2026-01-01' },
        { demoId: '4', round: 2, side: 'ct', playedAt: '2026-02-01' },
      ],
      'Smoke on A & B',
      16.6,
    )
    const query = new URLSearchParams(path.split('?')[1])
    expect(query.get('title')).toBe('Smoke on A & B')
    expect(query.get('t')).toBe('17')
    expect(parseOverlay(query.get('rounds')!)).toEqual([
      { demoId: '4', round: 2, side: 'ct' },
      { demoId: '3', round: 12, side: 't' },
    ])
  })

  it('leaves out what is not a round, and rounds past the limit', () => {
    expect(parseOverlay('1.2.t x 3.4.spectator ../5.1.t')).toEqual([{ demoId: '1', round: 2, side: 't' }])
    expect(parseOverlay(Array.from({ length: 60 }, (_, index) => `1.${index}.t`).join(' '))).toHaveLength(MAX_OVERLAID)
  })

  it('groups rounds by map and side', () => {
    const groups = overlayGroups([overlaid('1', 'de_nuke', 't'), overlaid('2', 'de_dust2', 'ct'), overlaid('3', 'de_dust2', 'ct')])
    expect(groups.map(({ mapName, side, rounds }) => [mapName, side, rounds.length])).toEqual([
      ['de_dust2', 'ct', 2],
      ['de_nuke', 't', 1],
    ])
  })

  it('shows the living players of the side, until the end of each round', () => {
    const kill = { seconds: 0.8, attacker: 'b', victim: 'a', assister: null, flashAssist: false, weapon: null, headshot: false }
    const rounds = [overlaid('1', 'de_nuke', 't'), overlaid('2', 'de_nuke', 't', [kill])]
    expect(overlayAt(rounds, 0.5).points.map(({ steamid, x, round }) => [steamid, x, round.demoId])).toEqual([
      ['a', 5, '1'],
      ['a', 5, '2'],
    ])
    expect(overlayAt(rounds, 0.9).points).toHaveLength(1)
    expect(overlayAt(rounds, 2).points).toEqual([])
    expect(overlayPlayers(rounds)).toEqual([{ steamid: 'a', name: 'Ann', rounds: 2 }])
  })
})
