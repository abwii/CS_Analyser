import { describe, expect, it } from 'vitest'
import type { Strat } from '../types'
import { describeStrat, emptyRole, emptyStrat, parseClock, sheetOf } from './strats'

function strat(id: string, players: string[]): Strat {
  return { ...emptyStrat('de_nuke'), id, updatedAt: '', roles: players.map((playerId) => ({ ...emptyRole(), playerId, name: `role of ${playerId}` })) }
}

describe('parseClock', () => {
  it('reads minutes and seconds, or seconds alone', () => {
    expect(parseClock('1:05')).toBe(65)
    expect(parseClock(' 42 ')).toBe(42)
    expect(parseClock('soon')).toBeNull()
    expect(parseClock('')).toBeNull()
  })
})

describe('describeStrat', () => {
  it('leaves out a buy that does not matter', () => {
    expect(describeStrat(emptyStrat('de_nuke'))).toBe('T, Execute')
    expect(describeStrat({ ...emptyStrat('de_nuke'), side: 'ct', type: 'anti_eco', buy: 'full' })).toBe('CT, Anti-eco, Full buy')
  })
})

describe('sheetOf', () => {
  it('keeps the strats where the player has a role', () => {
    const lines = sheetOf([strat('a', ['1', '2']), strat('b', ['2']), strat('c', ['', '1'])], '1')
    expect(lines.map(({ strat: { id }, role }) => [id, role.name])).toEqual([
      ['a', 'role of 1'],
      ['c', 'role of 1'],
    ])
  })
})
