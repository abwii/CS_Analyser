import type { DuelReport } from '../types'
import { apiGet } from './client'

export function fetchDuels(teamId: string, mapName: string, matches: string): Promise<DuelReport> {
  return apiGet<DuelReport>(`/teams/${teamId}/duels?map=${encodeURIComponent(mapName)}&${matches}`)
}
