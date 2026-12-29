import { apiDelete, apiGet, apiSend } from './client'
import type { PlannedPractice, PracticeDetails, PracticeInput, PresenceAnswer } from '../types'

export function fetchPractices(): Promise<PlannedPractice[]> {
  return apiGet<PlannedPractice[]>('/practices')
}

export function fetchPractice(teamId: string, practiceId: string): Promise<PracticeDetails> {
  return apiGet<PracticeDetails>(`/teams/${teamId}/practices/${practiceId}`)
}

export function createPractice(teamId: string, input: PracticeInput): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${teamId}/practices`, 'POST', input)
}

export function updatePractice(teamId: string, practiceId: string, input: PracticeInput): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/practices/${practiceId}`, 'PUT', input)
}

export function deletePractice(teamId: string, practiceId: string): Promise<void> {
  return apiDelete(`/teams/${teamId}/practices/${practiceId}`)
}

/** Without a player, the answer is the one of the viewer. */
export function answerPractice(teamId: string, practiceId: string, answer: PresenceAnswer, playerId = ''): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/practices/${practiceId}/presence`, 'PUT', { playerId, answer })
}
