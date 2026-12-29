import { describe, expect, it } from 'vitest'
import type { PlannedMatch, ReviewNote } from '../types'
import { nextUp } from './nextUp'

const now = new Date(2027, 0, 10, 22, 0)
const match = (id: string, date: Date) =>
  ({ id, teamId: '1', teamName: 'Home', opponentName: `Rivals ${id}`, format: 'BO1', scheduledAt: date.toISOString() }) as PlannedMatch
const note = (status: string, canReview = true) => ({ status, canReview }) as ReviewNote

describe('nextUp', () => {
  it('shows the closest match to come, counted in days of the calendar', () => {
    const matches = [match('a', new Date(2027, 0, 20)), match('b', new Date(2027, 0, 11, 1, 0)), match('c', new Date(2027, 0, 9))]
    const [item, ...others] = nextUp(matches, [], now)
    expect(item.title).toBe('Home vs Rivals b')
    expect(item.text).toContain('Tomorrow')
    expect(others).toEqual([])
  })

  it('counts only the notes the person still has to see', () => {
    const items = nextUp([], [note('to_review'), note('to_review'), note('seen'), note('to_review', false)], now)
    expect(items.map((item) => item.title)).toEqual(['2 moments to review'])
  })

  it('says nothing when nothing waits', () => {
    expect(nextUp([], [], now)).toEqual([])
  })
})
