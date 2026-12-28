import { apiDelete, apiGet, apiSend } from './client'
import type { Team, TeamDashboard, TeamScouting } from '../types'

export interface TeamInput {
  name: string
  members: string[]
}

export function fetchTeams(): Promise<Team[]> {
  return apiGet<Team[]>('/admin/teams')
}

export function fetchTeamDashboard(id: string, types: string): Promise<TeamDashboard> {
  return apiGet<TeamDashboard>(`/admin/teams/${id}/dashboard?types=${types}`)
}

export function fetchTeamScouting(id: string, types: string): Promise<TeamScouting> {
  return apiGet<TeamScouting>(`/admin/teams/${id}/scouting?types=${types}`)
}

export function createTeam(input: TeamInput): Promise<Team> {
  return apiSend<Team>('/admin/teams', 'POST', input)
}

export function renameTeam(id: string, name: string): Promise<{ id: string; name: string }> {
  return apiSend<{ id: string; name: string }>(`/admin/teams/${id}`, 'PUT', { name })
}

export function updateTeamMembers(id: string, members: string[]): Promise<{ id: string; members: string[] }> {
  return apiSend<{ id: string; members: string[] }>(`/admin/teams/${id}/members`, 'PUT', { members })
}

export function deleteTeam(id: string): Promise<void> {
  return apiDelete(`/admin/teams/${id}`)
}
