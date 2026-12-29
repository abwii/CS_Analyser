import { describe, expect, it } from 'vitest'
import type { HabitMatch, HabitVerdict } from '../types'
import { habitReport } from './habitReport'

function verdict(rule: HabitVerdict['rule'], kind: HabitVerdict['kind'], value: number, label = ''): HabitVerdict {
  return { rule, kind, value, label, threshold: 0, unit: '%', approximate: false, rounds: [] }
}

function match(verdicts: HabitVerdict[] = []): HabitMatch {
  return { demoId: '1', mapName: 'de_nuke', playedAt: '2026-01-01T00:00:00Z', verdicts }
}

describe('habitReport', () => {
  it('tells strengths, weaknesses, then what comes back', () => {
    const predictable = verdict('setups', 'bad', 70, 'Predictable CT position')
    const report = habitReport([verdict('kast', 'good', 80), predictable], [match([predictable]), match(), match([predictable])])
    expect(report).toEqual([
      'Over the last 3 matches. Strengths: They contribute in 80% of rounds (kill, assist, survival or traded death).',
      'To work on: Their CT position is predictable: they hold the same area in 70% of rounds.',
      'Keeps coming back: predictable CT position (2 of 3 matches).',
    ])
  })

  it('writes the number as the rule counts it', () => {
    expect(habitReport([verdict('survival', 'bad', 0.9), verdict('unused_utility', 'bad', 512.4)], [match()])[0]).toContain(
      'at 0.90 deaths per round. They die with their grenades: $512 left',
    )
  })

  it('leaves what is only approximate out of the sentences', () => {
    const openings = { ...verdict('openings', 'bad', 0), approximate: true }
    const doubt = 'What is marked ≈ comes from too few cases to be sure.'
    expect(habitReport([openings], [match()])).toEqual([`In the only match on record. ${doubt}`])
    expect(habitReport([verdict('kast', 'good', 80), openings], [match()])[1]).toBe(doubt)
  })

  it('says it when nothing stands out', () => {
    expect(habitReport([], [])).toEqual([])
    expect(habitReport([], [match()])[0]).toMatch(/^In the only match on record\. No habit/)
  })
})
