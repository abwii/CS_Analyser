import { describe, expect, it } from 'vitest'
import type { Duel, RoundReference } from '../types'
import { ANY_DUEL, balanceOf, duelPlayers, duelReplay, duelZones, filterDuels } from './duels'

const round = (demoId: string, number: number, side: 't' | 'ct') => ({ demoId, round: number, side }) as RoundReference
const duel = (changes: Partial<Duel>): Duel => ({
  round: 0,
  seconds: 20,
  won: true,
  first: false,
  player: '1',
  enemy: '9',
  weapon: 'ak47',
  headshot: false,
  at: { x: 0, y: 0, z: 0 },
  callout: 'Middle',
  enemyAt: { x: 0, y: 0, z: 0 },
  ...changes,
})

const report = {
  rounds: [round('4', 2, 't'), round('4', 15, 'ct')],
  duels: [duel({ first: true }), duel({ player: '2', weapon: 'awp', won: false }), duel({ round: 1, weapon: 'm4a1', seconds: 3 }), duel({ round: 1, weapon: 'awp' })],
}

describe('duels', () => {
  it('keeps the duels asked for', () => {
    const kept = (changes: object) => filterDuels(report, { ...ANY_DUEL, ...changes }).map((item) => report.duels.indexOf(item))
    expect(kept({})).toEqual([0, 1, 2, 3])
    expect(kept({ player: '1', side: 'ct' })).toEqual([2, 3])
    expect(kept({ weapon: 'class:rifle' })).toEqual([0, 2])
    expect(kept({ weapon: 'awp', result: 'lost' })).toEqual([1])
    expect(kept({ first: true })).toEqual([0])
  })

  it('sums up each zone, and concludes nothing from a few duels', () => {
    const spots = [1, 2, 3, 4, 100].map((x) => duel({ at: { x, y: 0, z: 0 }, won: x < 4 }))
    const zones = duelZones([duel({ callout: 'Ramp' }), ...spots], 5)
    expect(zones.map(({ callout, won, percent, x }) => [callout, won, percent, x])).toEqual([
      ['Middle', 3, 60, 3],
      ['Ramp', 1, null, 0],
    ])
    expect([60, 50, 40, null].map(balanceOf)).toEqual(['good', 'even', 'bad', 'even'])
  })

  it('opens the replay 5 seconds before', () => {
    expect(duelReplay(report, report.duels[0])).toBe('/demos/4/replay?round=2&t=15')
    expect(duelReplay(report, report.duels[2])).toBe('/demos/4/replay?round=15&t=0')
  })

  it('lists the players by number of duels', () => {
    expect(duelPlayers(report.duels)).toEqual([
      { player: '1', duels: 3 },
      { player: '2', duels: 1 },
    ])
  })
})
