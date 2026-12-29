import type { QuizAnswer, QuizQuestion } from '../types'
import { tr } from './i18n'

export const ANSWERS: QuizAnswer[] = ['A', 'B', 'back']
export const ANSWER_LABELS: Record<QuizAnswer, string> = { A: tr('Site A'), B: tr('Site B'), back: tr('Turns back') }
/** After "you said". */
export const SAID: Record<QuizAnswer, string> = { A: 'A', B: 'B', back: tr('they turn back') }

/** Speed of the first seconds of a round. */
export const ASK_SPEED = 2
/** How long the rest of a round may take to watch, in real seconds. */
const REVEAL_SECONDS = 12

/** Fast enough for a series to stay under five minutes, however long the round is. */
export function revealSpeed(from: number, until: number): number {
  return Math.max(ASK_SPEED, (until - from) / REVEAL_SECONDS)
}

/** What happened, once the answer is given. */
export function describeOutcome({ answer, site }: QuizQuestion): string {
  return answer === 'back' ? tr('They showed up on the {other} side, then ended on {site}.', { other: site === 'A' ? 'B' : 'A', site }) : tr('They went to {site}.', { site })
}

export interface QuizScore {
  right: number
  of: number
  /** Same rounds, answered by the application. */
  guessed: number
  guessedOf: number
}

export function scoreOf(questions: QuizQuestion[], answers: QuizAnswer[]): QuizScore {
  const asked = questions.slice(0, answers.length)
  return {
    right: asked.filter((question, i) => question.answer === answers[i]).length,
    of: asked.length,
    guessed: asked.filter((question) => question.guess === question.answer).length,
    guessedOf: asked.filter((question) => question.guess !== '').length,
  }
}

export function quizPath(teamId: string, mapName: string): string {
  return `/teams/${teamId}/quiz/${mapName}`
}
