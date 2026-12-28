import type { MatchType } from '../types'

export const MATCH_TYPE_LABELS: Record<MatchType, string> = {
  official: 'Official',
  scrim: 'Scrim',
  matchmaking: 'Matchmaking',
}

export const MATCH_TYPES = Object.keys(MATCH_TYPE_LABELS) as MatchType[]

/** Choices offered to filter stats. The value is the `types` query parameter. */
export const MATCH_TYPE_FILTERS = [
  { label: 'All matches', value: '' },
  { label: 'Without scrims', value: 'official,matchmaking' },
  { label: 'Officials only', value: 'official' },
  { label: 'Scrims only', value: 'scrim' },
]
