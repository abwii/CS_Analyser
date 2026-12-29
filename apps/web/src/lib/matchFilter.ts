import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { Season } from '../types'
import { tr } from './i18n'

/** What the pages of a team get from the bar above them. */
export interface TeamPageContext {
  /** Id of the season to keep, or empty for every match. */
  season: string
  /** One of PERIODS. */
  period: string
  seasons: Season[]
  chooseSeason: (id: string) => void
  reloadSeasons: () => Promise<void>
}

/** How far back to look. The value is the query parameter itself. */
export const PERIODS = [
  { label: tr('Every match'), value: '' },
  { label: tr('Last 5 matches'), value: 'latest=5' },
  { label: tr('Last 10 matches'), value: 'latest=10' },
  { label: tr('Last 30 days'), value: 'days=30' },
  { label: tr('Last 3 months'), value: 'days=90' },
]

export function useTeamPage(): TeamPageContext {
  return useOutletContext<TeamPageContext>()
}

/** Query parameters that keep some matches. The same choice gives the same text. */
export function matchQuery(types: string, season: string, period = ''): string {
  const query = new URLSearchParams(period)
  for (const [name, value] of Object.entries({ types, season })) {
    if (value) {
      query.set(name, value)
    }
  }
  return query.toString()
}

/** The matches the numbers of a page come from. */
export function useMatchFilter() {
  const { season, period } = useTeamPage()
  const [types, setTypes] = useState('')
  return {
    types,
    setTypes,
    query: matchQuery(types, season, period),
    /** The same without the period, to compare the last matches with older ones. */
    anyDateQuery: matchQuery(types, season),
    filtered: types !== '' || season !== '' || period !== '',
  }
}
