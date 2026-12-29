import type { OpeningExplorer, Practice, Recognition, Side, Strat, StratAccuracy, StratBook, StratInput } from '../types'
import { getLanguage } from '../lib/i18n'
import { apiDelete, apiGet, apiSend } from './client'

export function fetchStratBook(teamId: string): Promise<StratBook> {
  return apiGet<StratBook>(`/teams/${teamId}/strats`)
}

/** What a side played in a round, written as a strat that is not saved yet. */
export function fetchStratDraft(teamId: string, demoId: string, round: string, side: Side): Promise<StratInput> {
  return apiGet<StratInput>(`/teams/${teamId}/strats/draft?${new URLSearchParams({ demo: demoId, round, side })}`)
}

export function createStrat(teamId: string, strat: StratInput): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${teamId}/strats`, 'POST', strat)
}

export function updateStrat(teamId: string, stratId: string, strat: StratInput): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/strats/${stratId}`, 'PUT', strat)
}

export function deleteStrat(teamId: string, strat: Strat): Promise<void> {
  return apiDelete(`/teams/${teamId}/strats/${strat.id}`)
}

export function fetchPractice(teamId: string, stratId: string): Promise<Practice> {
  return apiGet<Practice>(`/teams/${teamId}/strats/${stratId}/practice`)
}

/** Adds the classic plans of a map that the book does not have yet. */
export function addClassicStrats(teamId: string, mapName: string): Promise<{ added: number }> {
  return apiSend<{ added: number }>(`/teams/${teamId}/strats/starter`, 'POST', { mapName, language: getLanguage() })
}

export function fetchRecognition(teamId: string, demoId: string): Promise<Recognition> {
  return apiGet<Recognition>(`/teams/${teamId}/strats/recognition?demo=${demoId}`)
}

export function fetchStratAccuracy(teamId: string): Promise<StratAccuracy> {
  return apiGet<StratAccuracy>(`/teams/${teamId}/strats/accuracy`)
}

/** Says what a round was: a strat of the book, "none", or empty to take it back. */
export function confirmStrat(teamId: string, input: { demoId: string; round: number; stratId: string }): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/round-strats`, 'PUT', input)
}

export function fetchOpenings(teamId: string, mapName: string, matches: string): Promise<OpeningExplorer> {
  return apiGet<OpeningExplorer>(`/teams/${teamId}/openings?map=${encodeURIComponent(mapName)}&${matches}`)
}

/** Adds a strat to the book from rounds that look alike. It is written from the first one. */
export function saveGroup(teamId: string, input: { name: string; side: Side; rounds: { demoId: string; round: number }[] }): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${teamId}/strats/group`, 'POST', input)
}
