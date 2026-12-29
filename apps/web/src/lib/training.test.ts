import { describe, expect, it } from 'vitest'
import type { HabitVerdict, OpeningExplorer, PlannedMatch, PlayerHabits, Strat, Teamwork } from '../types'
import { describeTrend, formatStatistic, sortStatistics } from './progress'
import { buildSession } from './training'

const verdict = (rule: HabitVerdict['rule'], kind: HabitVerdict['kind']): HabitVerdict => ({ rule, kind, label: '', value: 0, threshold: 0, unit: '%', approximate: false, rounds: [] })
const habits = (...overall: HabitVerdict[]): PlayerHabits => ({ overall, matches: [], rounds: [] })

const teamwork = {
  weaknesses: ['retake_a', 'trades', 'pistols'],
  measures: [
    { id: 'retake_a', count: 2, of: 20, good: [], bad: [], usual: 25, sure: true },
    { id: 'trades', count: 10, of: 50, good: [], bad: [], usual: 25, sure: false },
    { id: 'pistols', count: 1, of: 6, good: [], bad: [], usual: 50, sure: false },
  ],
} as unknown as Teamwork

const match = { id: '4', teamId: '1', opponentId: '2', opponentName: 'Rivals', scheduledAt: '2026-12-30T20:00:00Z', maps: ['de_dust2'] } as PlannedMatch
const openings = {
  mapName: 'de_dust2',
  rounds: [{ demoId: '9', round: 7, side: 't', space: 'Catwalk', start: 'a' }],
  groups: [
    { side: 't', buy: 'full', rounds: [0, 1, 2], typical: 0, name: 'A default', stratId: '' },
    { side: 't', buy: 'full', rounds: [3, 4, 5, 6], typical: 0, name: 'A execute', stratId: '8' },
  ],
} as unknown as OpeningExplorer

describe('buildSession', () => {
  it('works on weaknesses, then on the next opponent', () => {
    const blocks = buildSession({
      teamId: '1',
      teamwork,
      habits: [
        { name: 'Ann', habits: habits(verdict('kast', 'good'), verdict('flashes', 'bad')) },
        { name: 'Bob', habits: habits(verdict('kast', 'good')) },
      ],
      match,
      openings,
      opponentStrats: [{ id: '8', name: 'Fast A', counter: 'Smoke long early' } as Strat],
    })
    expect(blocks.map((block) => block.title)).toEqual(['Warm up on your own', 'Retake of A', 'Trades in pairs', 'Against Rivals', 'Our strats'])
    expect(blocks[0].steps).toHaveLength(1)
    expect(blocks[0].steps[0].text).toContain('Ann: Flashes that reach')
    expect(blocks[1].why).toBe('Fails to retake A: 10% (2 of 20), usually 25%.')
    expect(blocks[2].why).toContain('to confirm with more rounds')
    expect(blocks[3].steps[0].path).toBe('/teams/2/quiz/de_dust2')
    expect(blocks[3].steps[1]).toEqual({
      text: 'A default from Catwalk, seen 3 times. Watch the typical round and agree on an answer.',
      path: '/demos/9/replay?round=7',
    })
    expect(blocks[3].steps[2].text).toBe('Fast A, seen 4 times. Our answer: Smoke long early')
  })

  it('still gives something to do without a match to come', () => {
    const blocks = buildSession({ teamId: '1', teamwork: { ...teamwork, weaknesses: [] }, habits: [], match: null, openings: null, opponentStrats: [] })
    expect(blocks.map((block) => block.title)).toEqual(['Our strats'])
  })
})

describe('trends', () => {
  const trend = { before: 40, now: 60, beforeMatches: 8, nowMatches: 5, change: 'better' as const }

  it('says when luck could explain a change', () => {
    expect(describeTrend(trend, '%')).toBe('Better: 60% over 5 matches, 40% over the 8 before.')
    expect(describeTrend({ ...trend, change: 'unclear' }, '%')).toContain('Luck could explain')
    expect(describeTrend({ ...trend, change: 'too_few', nowMatches: 1 }, '%')).toContain('60% over 1 match,')
    expect(describeTrend({ ...trend, now: null }, '%')).toBe('No match yet.')
    expect(describeTrend({ ...trend, before: null }, '%')).toContain('nothing before')
  })

  it('writes values with their unit', () => {
    expect(formatStatistic(312.4, '$ of grenades left at death')).toBe('$312')
    expect(formatStatistic(0.333, 'enemies blinded per flash')).toBe('0.33')
    expect(formatStatistic(81.2, 'ADR')).toBe('81')
  })

  it('puts what gets worse first and hides what was never measured', () => {
    const statistic = (id: string, change: 'better' | 'worse' | 'unclear', points = 1) => ({
      id,
      unit: '%',
      higherIsBetter: true,
      minSample: 5,
      points: Array.from({ length: points }, () => ({ demoId: '1', mapName: '', playedAt: '', matchType: 'official' as const, value: 1, of: 1 })),
      official: { ...trend, change },
      practice: { ...trend, change: 'too_few' as const },
    })
    const sorted = sortStatistics([statistic('a', 'unclear'), statistic('b', 'better'), statistic('c', 'worse'), statistic('d', 'worse', 0)])
    expect(sorted.map(({ id }) => id)).toEqual(['c', 'b', 'a'])
  })
})
