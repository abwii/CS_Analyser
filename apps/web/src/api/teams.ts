import { apiDelete, apiGet, apiSend } from './client'
import { getSteamToken } from '../lib/auth'
import type {
  GoalInput,
  JoinedTeam,
  Progress,
  Team,
  TeamDashboard,
  TeamDossier,
  TeamInvite,
  TeamMember,
  TeamRole,
  TeamScouting,
  Teamwork,
} from '../types'

export interface TeamInput {
  name: string
  members: string[]
  /** Team that follows this one as an opponent. */
  ownerTeamId?: string
}

export function fetchTeams(): Promise<Team[]> {
  return apiGet<Team[]>('/teams')
}

export function fetchTeamDashboard(id: string, types: string): Promise<TeamDashboard> {
  return apiGet<TeamDashboard>(`/teams/${id}/dashboard?types=${types}`)
}

export function fetchTeamScouting(id: string, types: string): Promise<TeamScouting> {
  return apiGet<TeamScouting>(`/teams/${id}/scouting?types=${types}`)
}

export function fetchTeamDossier(id: string, mapName: string, types: string): Promise<TeamDossier> {
  return apiGet<TeamDossier>(`/teams/${id}/dossier?map=${encodeURIComponent(mapName)}&types=${types}`)
}

export function fetchTeamwork(id: string, types: string): Promise<Teamwork> {
  return apiGet<Teamwork>(`/teams/${id}/teamwork?types=${types}`)
}

export function createTeam(input: TeamInput): Promise<Team> {
  return apiSend<Team>('/teams', 'POST', input)
}

export function updateTeam(id: string, input: TeamInput): Promise<void> {
  return apiSend<void>(`/teams/${id}`, 'PUT', input)
}

export function deleteTeam(id: string): Promise<void> {
  return apiDelete(`/teams/${id}`)
}

export function fetchTeamMembers(id: string): Promise<TeamMember[]> {
  return apiGet<TeamMember[]>(`/teams/${id}/members`)
}

export function setMemberRole(id: string, playerId: string, role: TeamRole): Promise<void> {
  return apiSend<void>(`/teams/${id}/members/${playerId}`, 'PUT', { role })
}

export function removeMember(id: string, playerId: string): Promise<void> {
  return apiDelete(`/teams/${id}/members/${playerId}`)
}

export function createInvite(id: string, role: TeamRole): Promise<TeamInvite> {
  return apiSend<TeamInvite>(`/teams/${id}/invites`, 'POST', { role })
}

/** Joins with the Steam account, even when an administrator is also signed in. */
export function joinTeam(token: string): Promise<JoinedTeam> {
  return apiSend<JoinedTeam>(`/invites/${token}`, 'POST', undefined, getSteamToken())
}

/** Curves and goals of a team, or of one of its players. */
export function fetchProgress(id: string, playerId: string): Promise<Progress> {
  return apiGet<Progress>(`/teams/${id}/progress${playerId ? `?player=${playerId}` : ''}`)
}

export function createGoal(id: string, goal: GoalInput & { playerId: string }): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${id}/goals`, 'POST', goal)
}

export function deleteGoal(id: string, goalId: string): Promise<void> {
  return apiDelete(`/teams/${id}/goals/${goalId}`)
}

/** Shows a team to anyone signed in, or stops. Administrators only. */
export function setExampleTeam(id: string, example: boolean): Promise<void> {
  return apiSend<void>(`/admin/teams/${id}/example`, 'PUT', { example })
}
