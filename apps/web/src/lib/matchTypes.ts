import type { MatchType } from '../types'
import { tr } from './i18n'

export const MATCH_TYPE_LABELS: Record<MatchType, string> = {
  official: tr('Official'),
  scrim: tr('Scrim'),
  matchmaking: tr('Matchmaking'),
}

export const MATCH_TYPES = Object.keys(MATCH_TYPE_LABELS) as MatchType[]

/** Choices offered to filter stats. The value is the `types` query parameter. */
export const MATCH_TYPE_FILTERS = [
  { label: tr('All matches'), value: '' },
  { label: tr('Without scrims'), value: 'official,matchmaking' },
  { label: tr('Officials only'), value: 'official' },
  { label: tr('Scrims only'), value: 'scrim' },
]
