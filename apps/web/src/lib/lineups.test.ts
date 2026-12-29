import { describe, expect, it } from 'vitest'
import type { FoundLineup, GrenadeTarget } from '../types'
import { ANY_GRENADE, consoleCommand, describeThrow, filterTargets, lineupName, stepOf, throwersOf, withStep } from './lineups'
import { MAX_STEPS, emptyStrat } from './strats'

const lineup: FoundLineup = {
  demoId: '1', number: 3, kind: 'smoke', side: 't', style: 'jump', strength: 'full', crouched: false, steady: true, pitch: -21.456, yaw: 90,
  from: { x: -1024.031, y: 512, z: 64.03 }, fromCallout: 'TSpawn', landed: { x: 1, y: 2, z: 3 }, landedCallout: 'Window',
  count: 3, players: [{ playerId: 'a', count: 2 }, { playerId: 'b', count: 1 }], seconds: 12.4, examples: [],
}
const target = (lineups: FoundLineup[]): GrenadeTarget => ({ kind: 'smoke', callout: 'Window', at: lineup.landed, count: 0, lineups })

describe('lineups', () => {
  it('says how to throw and where to stand', () => {
    expect(describeThrow({ ...lineup, crouched: true })).toBe('Jump throw, left click, crouched')
    expect(describeThrow({ ...lineup, style: 'stand', strength: '' })).toBe('Standing throw')
    expect(consoleCommand(lineup)).toBe('setpos -1024.03 512 64.03; setang -21.46 90 0')
    expect(lineupName(lineup)).toBe('Smoke Window from T Spawn')
  })

  it('leaves out what is thrown on the move unless asked for', () => {
    const moving = { ...lineup, number: 4, steady: false, count: 5, side: 'ct' as const, players: [{ playerId: 'c', count: 5 }] }
    const targets = [target([lineup]), target([moving, { ...lineup, number: 5, count: 1 }])]
    expect(filterTargets(targets, ANY_GRENADE).map((one) => one.count)).toEqual([3, 1])
    expect(filterTargets(targets, { ...ANY_GRENADE, moving: true }).map((one) => one.count)).toEqual([6, 3])
    expect(filterTargets(targets, { ...ANY_GRENADE, moving: true, side: 'ct' })).toHaveLength(1)
    expect(filterTargets(targets, { ...ANY_GRENADE, kind: 'flash' })).toEqual([])
    expect(filterTargets(targets, { ...ANY_GRENADE, player: 'c' })).toEqual([])
    expect(throwersOf(targets)[0]).toEqual({ playerId: 'c', count: 5 })
  })

  it('adds a grenade to a role, in the order of the round', () => {
    const strat = emptyStrat('de_mirage')
    strat.roles[1].steps = [{ seconds: 30, kind: 'move', place: 'Ramp' }]
    const changed = withStep(strat, 1, stepOf(lineup, 12))
    expect(changed?.roles[1].steps.map((step) => step.seconds)).toEqual([12, 30])
    expect(changed?.roles[1].steps[0].throw).toEqual({ style: 'jump', strength: 'full', crouched: false, steady: true, pitch: -21.456, yaw: 90 })
    strat.roles[1].steps = Array.from({ length: MAX_STEPS }, () => ({ seconds: 1, kind: 'move', place: 'Ramp' }))
    expect(withStep(strat, 1, stepOf(lineup, 12))).toBeNull()
    expect(withStep(strat, 9, stepOf(lineup, 12))).toBeNull()
  })
})
