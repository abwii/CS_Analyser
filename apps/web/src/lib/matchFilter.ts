import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { Season } from '../types'

/** What the pages of a team get from the bar above them. */
export interface TeamPageContext {
  /** Id of the season to keep, or empty for every match. */
  season: string
  seasons: Season[]
  chooseSeason: (id: string) => void
  reloadSeasons: () => Promise<void>
}

export function useTeamPage(): TeamPageContext {
  return useOutletContext<TeamPageContext>()
}

/** Query parameters that keep some matches. The same choice gives the same text. */
export function matchQuery(types: string, season: string): string {
  return new URLSearchParams(Object.entries({ types, season }).filter(([, value]) => value)).toString()
}

/** The matches the numbers of a page come from. */
export function useMatchFilter() {
  const { season } = useTeamPage()
  const [types, setTypes] = useState('')
  return { types, setTypes, query: matchQuery(types, season), filtered: types !== '' || season !== '' }
}
