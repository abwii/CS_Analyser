import { describe, expect, it } from 'vitest'
import { formatDuration, secondsSince } from './duration'

describe('formatDuration', () => {
  it('keeps the largest unit that says enough', () => {
    expect([8.4, 59, 60, 3599, 3600, 47 * 3600, 48 * 3600].map(formatDuration)).toEqual(['8 s', '59 s', '1 min', '59 min', '1 h', '47 h', '2 days'])
  })
})

describe('secondsSince', () => {
  it('is never negative, even when the clocks differ', () => {
    const now = Date.parse('2026-01-01T12:00:00Z')
    expect(secondsSince('2026-01-01T11:59:00Z', now)).toBe(60)
    expect(secondsSince('2026-01-01T12:00:05Z', now)).toBe(0)
  })
})
