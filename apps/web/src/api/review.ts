import type { DemoReview, ReviewNote, ReviewNoteInput, ReviewStatus } from '../types'
import { apiDelete, apiGet, apiSend } from './client'

export function fetchDemoReview(demoId: string): Promise<DemoReview> {
  return apiGet<DemoReview>(`/demos/${demoId}/review`)
}

/** Notes of every team of the signed-in person, latest first. */
export function fetchNotes(demoId?: string): Promise<ReviewNote[]> {
  return apiGet<ReviewNote[]>(demoId ? `/notes?demo=${demoId}` : '/notes')
}

export function createNote(teamId: string, input: ReviewNoteInput): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${teamId}/notes`, 'POST', input)
}

export function setNoteStatus(note: ReviewNote, status: ReviewStatus): Promise<void> {
  return apiSend<void>(`/teams/${note.teamId}/notes/${note.id}/status`, 'PUT', { status })
}

export function deleteNote(note: ReviewNote): Promise<void> {
  return apiDelete(`/teams/${note.teamId}/notes/${note.id}`)
}
