import { apiGet, apiSend } from './client'
import { matchQuery } from '../lib/matchFilter'
import type { FaceitRecentMatches, FaceitStats, PaginatedMatches, PlayerHabits, PlayerPositions, PlayerProfile, PlayerSearchResult, RoundPeriod, Side, SteamSummary, UploadResult, WeaponReport } from '../types'

export function searchPlayers(text: string): Promise<PlayerSearchResult[]> {
  return apiGet<PlayerSearchResult[]>(`/players?search=${encodeURIComponent(text)}`)
}

export function fetchPlayerProfile(playerId: string): Promise<PlayerProfile> {
  return apiGet<PlayerProfile>(`/players/${playerId}/profile`)
}

export function fetchPlayerPositions(playerId: string, mapName: string, side: Side | '', period: RoundPeriod): Promise<PlayerPositions> {
  const query = new URLSearchParams()
  if (mapName) {
    query.set('map', mapName)
  }
  if (side) {
    query.set('side', side)
  }
  if (period.from !== undefined) {
    query.set('from', String(period.from))
  }
  if (period.to !== undefined) {
    query.set('to', String(period.to))
  }
  return apiGet<PlayerPositions>(`/players/${playerId}/positions?${query}`)
}

export function fetchPlayerMatches(playerId: string, page: number, pageSize: number): Promise<PaginatedMatches> {
  return apiGet<PaginatedMatches>(`/players/${playerId}/matches?page=${page}&pageSize=${pageSize}`)
}

export function fetchPlayerHabits(playerId: string): Promise<PlayerHabits> {
  return apiGet<PlayerHabits>(`/players/${playerId}/habits`)
}

export function fetchPlayerWeapons(playerId: string, latest: number, types: string): Promise<WeaponReport> {
  return apiGet<WeaponReport>(`/players/${playerId}/weapons?${matchQuery(types, '', `latest=${latest}`)}`)
}

export function fetchFaceitStats(playerId: string): Promise<FaceitStats> {
  return apiGet<FaceitStats>(`/players/${playerId}/faceit-stats`)
}

export function fetchFaceitRecentMatches(playerId: string): Promise<FaceitRecentMatches> {
  return apiGet<FaceitRecentMatches>(`/players/${playerId}/faceit-matches`)
}

export function importFaceitMatch(playerId: string, matchId: string, teamId: string): Promise<UploadResult> {
  return apiSend<UploadResult>(`/players/${playerId}/faceit-matches/${matchId}/import`, 'POST', { teamId })
}

export function fetchSteamSummary(playerId: string): Promise<SteamSummary> {
  return apiGet<SteamSummary>(`/players/${playerId}/steam-summary`)
}
