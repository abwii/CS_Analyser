import type { Season, SeasonMatch, TeamRecord } from '../types'
import { getLocale } from './i18n'

export function seasonName(season: Pick<Season, 'competition' | 'name'>): string {
  return `${season.competition} ${season.name}`.trim()
}

/** A day, such as 2026-01-31, in the time zone of the browser. */
export function dayOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** A day as people write it. It has no time zone, unlike a date. */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString(getLocale())
}

/** The season going on at a date. The shortest one wins: a cup may be played during a league. */
export function seasonAt(seasons: Season[], date: Date): Season | undefined {
  const day = dayOf(date)
  const length = (season: Season) => Date.parse(season.endsOn) - Date.parse(season.startsOn)
  return seasons.filter((season) => season.startsOn <= day && day <= season.endsOn).sort((a, b) => length(a) - length(b))[0]
}

export function recordOf(matches: SeasonMatch[]): TeamRecord {
  const wins = matches.filter((match) => match.ownScore > match.opponentScore).length
  const losses = matches.filter((match) => match.ownScore < match.opponentScore).length
  return { matches: matches.length, wins, losses, draws: matches.length - wins - losses }
}

export interface SeasonMap extends TeamRecord {
  mapName: string
  roundsWon: number
  roundsLost: number
}

/** Results on each map, the most played first. */
export function mapsOf(matches: SeasonMatch[]): SeasonMap[] {
  return [...new Set(matches.map((match) => match.mapName))]
    .map((mapName) => {
      const played = matches.filter((match) => match.mapName === mapName)
      return {
        mapName,
        ...recordOf(played),
        roundsWon: played.reduce((sum, match) => sum + match.ownScore, 0),
        roundsLost: played.reduce((sum, match) => sum + match.opponentScore, 0),
      }
    })
    .sort((a, b) => b.matches - a.matches || a.mapName.localeCompare(b.mapName))
}
