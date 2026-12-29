import { describe, expect, it } from 'vitest'
import { describeProgress, formatRemaining, retryDelay, SpeedMeter } from './sending'

describe('SpeedMeter', () => {
  it('waits for a few seconds, then follows the last ones only', () => {
    const meter = new SpeedMeter()
    expect(meter.add(0, 0)).toBe(0)
    expect(meter.add(1000, 9e6)).toBe(0)
    expect(meter.add(3000, 9e6)).toBe(3e6)
    for (let second = 4; second <= 40; second++) {
      meter.add(second * 1000, 9e6 + (second - 3) * 1e6)
    }
    expect(meter.add(41_000, 47e6)).toBeCloseTo(1e6)
  })
})

describe('describeProgress', () => {
  it('tells the share, the speed and the time left', () => {
    expect(describeProgress({ done: 100e6, speed: 2e6, waiting: false }, 400e6)).toBe('25% of 400 MB, 2.0 MB/s, about 3 min left')
    expect(describeProgress({ done: 0, speed: 0, waiting: false }, 400e6)).toBe('0% of 400 MB')
    expect(describeProgress({ done: 400e6, speed: 2e6, waiting: false }, 400e6)).toContain('finishing')
    expect(describeProgress({ done: 100e6, speed: 2e6, waiting: true }, 400e6)).toContain('connection is cut')
  })

  it('counts in hours when it is long', () => {
    expect(formatRemaining(30)).toBe('less than a minute left')
    expect(formatRemaining(3900)).toBe('about 1 h 5 min left')
  })
})

describe('retryDelay', () => {
  it('grows up to fifteen seconds', () => {
    expect([0, 1, 2, 3, 4, 9].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000])
  })
})
