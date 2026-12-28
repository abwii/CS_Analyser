import { describe, expect, it } from 'vitest'
import { guessMatchDate, toDateTimeInput } from './matchDate'

const lastModified = new Date(2026, 0, 20, 8, 0, 0).getTime()

describe('guessMatchDate', () => {
  it.each(['2026-01-11_19-05-30_94_de_ancient_a_vs_b.dem', 'auto0-20260111-190530-de_ancient.dem.zst'])(
    'reads the date in %s',
    (name) => {
      expect(guessMatchDate({ name, lastModified })).toEqual(new Date(2026, 0, 11, 19, 5, 30))
    },
  )

  it.each(['match.dem', '2026-13-45_19-05-30.dem', '1-f0bca136-7a93-4dea-896e-67830e117073-1-1.dem.zst'])(
    'uses the date of the file for %s',
    (name) => {
      expect(guessMatchDate({ name, lastModified }).getTime()).toBe(lastModified)
    },
  )
})

describe('toDateTimeInput', () => {
  it('keeps the local time', () => {
    expect(toDateTimeInput(new Date(2026, 0, 11, 19, 5).toISOString())).toBe('2026-01-11T19:05')
  })
})
