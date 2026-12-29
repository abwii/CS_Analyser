import { describe, expect, it } from 'vitest'
import type { PracticeStrat, Strat, TeamMeasure, TeamResults } from '../types'
import { planProgram, reviewGoal, reviewStrats, stratsToReview } from './practices'
import { OUR_STRATS } from './training'

const strat = (id: string, mapName = 'de_dust2') => ({ id, name: `Strat ${id}`, mapName }) as Strat
const result = (stratId: string, won: number, of: number) => ({ stratId, won: { rounds: Array.from({ length: won }, (_, i) => i), of, percent: null } }) as unknown as TeamResults

describe('stratsToReview', () => {
  it('takes the strats that lose, then those never played, on the map only', () => {
    const book = [strat('good'), strat('unseen'), strat('bad'), strat('worse'), strat('elsewhere', 'de_nuke')]
    const parts = stratsToReview(book, [result('good', 4, 5), result('bad', 1, 3), result('worse', 0, 4)], 'de_dust2')
    expect(parts.map((part) => part.stratId)).toEqual(['worse', 'bad', 'unseen'])
    expect(parts[0].detail).toBe('Won 0 of 4 in the latest matches.')
  })
})

describe('planProgram', () => {
  const blocks = [
    { title: 'Retakes', minutes: 20, why: 'Fails.', steps: [{ text: 'Play it.' }] },
    { title: OUR_STRATS, minutes: 20, why: 'Plan.', steps: [] },
  ]
  it('names the strats when some fit the map', () => {
    const strats = stratsToReview([strat('a')], [], 'de_dust2')
    expect(planProgram(blocks, strats).map((part) => part.title)).toEqual(['Retakes', 'Strat a'])
    expect(planProgram(blocks, []).map((part) => part.title)).toEqual(['Retakes', OUR_STRATS])
    expect(planProgram(blocks, [])[0].detail).toBe('Fails.\nPlay it.')
  })
})

describe('reviewGoal', () => {
  const measure = (count: number, of: number) => ({ id: 'openings', count, of }) as TeamMeasure
  it('compares with the matches before, and says when it cannot', () => {
    expect(reviewGoal({ now: measure(12, 20), before: measure(40, 100), matches: 5 })).toEqual({
      tone: 'good',
      title: 'Better than before',
      text: 'First kill: 12 of 20 (60%) in this practice, 40% over the 5 matches before.',
    })
    expect(reviewGoal({ now: measure(4, 20), before: measure(40, 100), matches: 5 }).tone).toBe('bad')
    expect(reviewGoal({ now: measure(9, 20), before: measure(40, 100), matches: 5 }).tone).toBe('neutral')
    expect(reviewGoal({ now: measure(3, 3), before: measure(40, 100), matches: 5 }).title).toBe('It came up too rarely to tell')
    expect(reviewGoal({ now: measure(9, 20), before: measure(0, 0), matches: 0 }).title).toBe('A first measure')
  })
})

describe('reviewStrats', () => {
  it('counts the planned strats that were played', () => {
    const line = (planned: boolean, rounds: number[]) => ({ planned, rounds }) as PracticeStrat
    expect(reviewStrats([line(true, [1]), line(true, []), line(false, [2])])).toBe('1 of the 2 planned strats played.')
    expect(reviewStrats([line(true, [1])])).toBe('Every planned strat was played.')
    expect(reviewStrats([line(false, [2])])).toBe('No strat was planned.')
  })
})
