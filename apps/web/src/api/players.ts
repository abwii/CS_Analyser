import { apiGet, apiSend } from './client'
import type { FaceitRecentMatches, FaceitStats, PaginatedMatches, PlayerHabits, PlayerProfile, SteamSummary, UploadResult } from '../types'

export function fetchPlayerProfile(playerId: string): Promise<PlayerProfile> {
  return apiGet<PlayerProfile>(`/players/${playerId}/profile`)
}

export function fetchPlayerMatches(playerId: string, page: number, pageSize: number): Promise<PaginatedMatches> {
  return apiGet<PaginatedMatches>(`/players/${playerId}/matches?page=${page}&pageSize=${pageSize}`)
}

export function fetchPlayerHabits(playerId: string): Promise<PlayerHabits> {
  return apiGet<PlayerHabits>(`/players/${playerId}/habits`)
}

export function fetchFaceitStats(playerId: string): Promise<FaceitStats> {
  return apiGet<FaceitStats>(`/players/${playerId}/faceit-stats`)
}

export function fetchFaceitRecentMatches(playerId: string): Promise<FaceitRecentMatches> {
  return apiGet<FaceitRecentMatches>(`/players/${playerId}/faceit-matches`)
}

export function importFaceitMatch(playerId: string, matchId: string): Promise<UploadResult> {
  return apiSend<UploadResult>(`/players/${playerId}/faceit-matches/${matchId}/import`, 'POST', {})
}

export function fetchSteamSummary(playerId: string): Promise<SteamSummary> {
  return apiGet<SteamSummary>(`/players/${playerId}/steam-summary`)
}
