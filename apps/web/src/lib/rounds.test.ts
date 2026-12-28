import { describe, expect, it } from 'vitest'
import { formatCallout, formatClock, formatMapName, formatRounds } from './rounds'

describe('formatCallout', () => {
  it('splits the words of the game', () => {
    expect(formatCallout('BombsiteA')).toBe('Bombsite A')
    expect(formatCallout('LongDoors')).toBe('Long Doors')
    expect(formatCallout('CTSpawn')).toBe('CT Spawn')
    expect(formatCallout('ARamp')).toBe('A Ramp')
    expect(formatCallout('TopofMid')).toBe('Top of Mid')
    expect(formatCallout('Top of Mid')).toBe('Top of Mid')
    expect(formatCallout('Pit')).toBe('Pit')
  })
})

describe('formatClock', () => {
  it('counts minutes and seconds', () => {
    expect(formatClock(4.6)).toBe('0:05')
    expect(formatClock(59.7)).toBe('1:00')
    expect(formatClock(75)).toBe('1:15')
    expect(formatClock(-1)).toBe('0:00')
  })
})

describe('formatRounds', () => {
  it('agrees with the count', () => {
    expect(formatRounds(1)).toBe('1 round')
    expect(formatRounds(0)).toBe('0 rounds')
  })
})

describe('formatMapName', () => {
  it('drops the prefix of the map', () => {
    expect(formatMapName('de_dust2')).toBe('Dust2')
    expect(formatMapName('workshop')).toBe('Workshop')
  })
})
