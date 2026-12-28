import { apiDelete, apiGet, apiSend } from './client'
import type { MatchInstruction, MatchPreparation, PlannedMatch, PlannedMatchInput } from '../types'

export function fetchMatches(): Promise<PlannedMatch[]> {
  return apiGet<PlannedMatch[]>('/matches')
}

export function fetchMatch(teamId: string, matchId: string): Promise<MatchPreparation> {
  return apiGet<MatchPreparation>(`/teams/${teamId}/matches/${matchId}`)
}

export function createMatch(teamId: string, input: PlannedMatchInput): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${teamId}/matches`, 'POST', input)
}

export function updateMatch(teamId: string, matchId: string, input: PlannedMatchInput): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/matches/${matchId}`, 'PUT', input)
}

export function deleteMatch(teamId: string, matchId: string): Promise<void> {
  return apiDelete(`/teams/${teamId}/matches/${matchId}`)
}

export function saveInstructions(teamId: string, matchId: string, instructions: MatchInstruction[]): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/matches/${matchId}/instructions`, 'PUT', instructions)
}
