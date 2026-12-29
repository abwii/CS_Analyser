import { describe, expect, it } from 'vitest'
import type { Season, SeasonMatch } from '../types'
import { dayOf, mapsOf, recordOf, seasonAt, seasonName } from './seasons'

const season = (id: string, startsOn: string, endsOn: string): Season => ({ id, teamId: '1', competition: 'League', name: id, startsOn, endsOn, matches: 0 })
const match = (mapName: string, ownScore: number, opponentScore: number): SeasonMatch => ({
  demoId: `${mapName}-${ownScore}`,
  mapName,
  playedAt: '2026-01-10T20:00:00Z',
  ownScore,
  opponentScore,
  opponent: '',
})

describe('seasons', () => {
  it('names an event that has no season', () => {
    expect(seasonName({ competition: 'Cup', name: '' })).toBe('Cup')
    expect(seasonName({ competition: 'League', name: 'S2' })).toBe('League S2')
  })

  it('finds the season of a date, first and last days included', () => {
    const seasons = [season('winter', '2026-01-01', '2026-03-31'), season('cup', '2026-02-01', '2026-02-03')]
    expect(seasonAt(seasons, new Date(2026, 0, 1, 0, 5))?.id).toBe('winter')
    expect(seasonAt(seasons, new Date(2026, 2, 31, 23, 55))?.id).toBe('winter')
    expect(seasonAt(seasons, new Date(2026, 1, 2))?.id).toBe('cup')
    expect(seasonAt(seasons, new Date(2026, 3, 1))).toBeUndefined()
    expect(dayOf(new Date(2026, 8, 5))).toBe('2026-09-05')
  })

  it('sums the results by map', () => {
    const matches = [match('de_nuke', 13, 5), match('de_dust2', 8, 13), match('de_nuke', 12, 12)]
    expect(recordOf(matches)).toEqual({ matches: 3, wins: 1, losses: 1, draws: 1 })
    expect(mapsOf(matches)[0]).toEqual({ mapName: 'de_nuke', matches: 2, wins: 1, losses: 0, draws: 1, roundsWon: 25, roundsLost: 17 })
  })
})
