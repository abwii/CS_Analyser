import { describe, expect, it } from 'vitest'
import type { MatchComparison } from '../types'
import { comparisonSeconds, describeComparison, isMoreOften } from './comparisons'

const shares = { expected: { rounds: [1, 2, 3], of: 10, percent: 30 }, played: { rounds: [4], of: 2, percent: null } }

describe('comparisons', () => {
  it('says what is compared', () => {
    const smoke: MatchComparison = { ...shares, side: 't', topic: 'utility', kind: 'smoke', zone: 'TopofMid', earliestSeconds: 20, latestSeconds: 26 }
    expect(describeComparison(smoke)).toBe('Smoke on Top of Mid (T, 0:20 to 0:26)')
    expect(comparisonSeconds(smoke)).toBe(17)
    const awp: MatchComparison = { ...shares, side: 'ct', topic: 'awp', player: 'one' }
    expect(describeComparison(awp)).toBe('one has the AWP (CT)')
    expect(comparisonSeconds(awp)).toBeUndefined()
  })

  it('compares counts of different sizes', () => {
    const site: MatchComparison = { ...shares, side: 't', topic: 'site', site: 'A' }
    expect(isMoreOften(site)).toBe(true)
    expect(isMoreOften({ ...site, played: { rounds: [], of: 0, percent: null } })).toBe(false)
  })
})
