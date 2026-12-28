import { describe, expect, it } from 'vitest'
import type { RecognisedRound } from '../types'
import { checkpointAt, describeAccuracy, describeReason } from './recognition'

const round: RecognisedRound = {
  round: 1,
  side: 't',
  confirmed: '',
  checkpoints: [10, 20, 30, 60].map((seconds) => ({ seconds, stratId: '', guesses: [] })),
}

describe('checkpointAt', () => {
  it('keeps the latest one reached', () => {
    expect(checkpointAt(round, 5, 90)).toBeNull()
    expect(checkpointAt(round, 10, 90)?.seconds).toBe(10)
    expect(checkpointAt(round, 59, 90)?.seconds).toBe(30)
    expect(checkpointAt(round, 80, 90)?.seconds).toBe(60)
  })

  it('says all it can at the end of a short round', () => {
    expect(checkpointAt(round, 41.6, 41.6)?.seconds).toBe(60)
  })
})

describe('describeReason', () => {
  it('speaks of players, grenades and duels', () => {
    expect(describeReason({ kind: 'zone', zone: 'LongDoors', players: 1, seconds: 0, otherSeconds: 0 })).toBe('1 player around Long Doors')
    expect(describeReason({ kind: 'smoke', zone: 'Ramp', players: 0, seconds: 30, otherSeconds: 34 })).toBe('Smoke on Ramp at 0:30, 0:34 in the book')
    expect(describeReason({ kind: 'fight', zone: 'Ramp', players: 0, seconds: 30, otherSeconds: 30.2 })).toBe('Duel at Ramp at 0:30')
  })
})

describe('describeAccuracy', () => {
  it('gives no percentage on a small sample', () => {
    expect(describeAccuracy({ checked: 0, named: 0, right: 0 })).toBe('')
    expect(describeAccuracy({ checked: 4, named: 3, right: 2 })).toBe('On 4 rounds checked by your team, it named 3 and got 2 right.')
    expect(describeAccuracy({ checked: 1, named: 0, right: 0 })).toBe('On 1 round checked by your team, it preferred not to name any strat.')
    expect(describeAccuracy({ checked: 30, named: 20, right: 17 })).toContain('right 85% of the time')
  })
})
