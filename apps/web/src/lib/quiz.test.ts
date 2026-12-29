import { describe, expect, it } from 'vitest'
import type { QuizQuestion } from '../types'
import { ASK_SPEED, describeOutcome, revealSpeed, scoreOf } from './quiz'

const question = (answer: QuizQuestion['answer'], site: 'A' | 'B', guess: QuizQuestion['guess']): QuizQuestion => ({
  demoId: '1', round: 1, playedAt: '', matchType: 'official', side: 't', buy: 'full', enemyBuy: 'full', won: true, durationSeconds: 90, answer, site, guess, until: 60,
})

describe('quiz', () => {
  it('scores the player and the application on the rounds answered', () => {
    const questions = [question('A', 'A', 'A'), question('back', 'B', 'A'), question('B', 'B', ''), question('A', 'A', 'A')]
    expect(scoreOf(questions, ['A', 'back', 'A'])).toEqual({ right: 2, of: 3, guessed: 1, guessedOf: 2 })
    expect(describeOutcome(questions[0])).toBe('They went to A.')
    expect(describeOutcome(questions[1])).toBe('They showed up on the A side, then ended on B.')
  })

  it('keeps a series of ten rounds under five minutes', () => {
    const longest = 115
    const round = 20 / ASK_SPEED + (longest - 20) / revealSpeed(20, longest)
    expect(10 * round).toBeLessThan(240)
    expect(revealSpeed(20, 30)).toBe(ASK_SPEED)
  })
})
