import { describe, expect, it } from 'vitest'
import { matchQuery } from './matchFilter'

describe('matchQuery', () => {
  it('leaves out what was not chosen', () => {
    expect(matchQuery('', '')).toBe('')
    expect(matchQuery('', '4')).toBe('season=4')
  })

  it('joins the type, the season and the period', () => {
    const query = new URLSearchParams(matchQuery('official,scrim', '4', 'latest=5'))
    expect(Object.fromEntries(query)).toEqual({ latest: '5', types: 'official,scrim', season: '4' })
  })
})
