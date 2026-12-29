import { apiDelete, apiGet, apiSend } from './client'
import type { Season, SeasonInput, SeasonReport } from '../types'

/** Seasons of a team, latest first. An opponent has those of the team that follows it. */
export function fetchSeasons(teamId: string): Promise<Season[]> {
  return apiGet<Season[]>(`/teams/${teamId}/seasons`)
}

export function fetchSeasonReport(teamId: string, seasonId: string): Promise<SeasonReport> {
  return apiGet<SeasonReport>(`/teams/${teamId}/seasons/${seasonId}`)
}

export function createSeason(teamId: string, input: SeasonInput): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${teamId}/seasons`, 'POST', input)
}

export function updateSeason(teamId: string, seasonId: string, input: SeasonInput): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/seasons/${seasonId}`, 'PUT', input)
}

export function deleteSeason(teamId: string, seasonId: string): Promise<void> {
  return apiDelete(`/teams/${teamId}/seasons/${seasonId}`)
}
