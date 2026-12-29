import type { QuizSeries, Side } from '../types'
import { apiGet } from './client'

export function fetchQuiz(teamId: string, mapName: string, side: Side, query: string): Promise<QuizSeries> {
  return apiGet<QuizSeries>(`/teams/${teamId}/quiz?${new URLSearchParams({ map: mapName, side })}&${query}`)
}
