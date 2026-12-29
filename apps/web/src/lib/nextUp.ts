import type { PlannedMatch, PlannedPractice, ReviewNote } from '../types'
import { practiceName, practicePlace } from './practices'
import { tr, trCount } from './i18n'

export interface NextUp {
  title: string
  text: string
  action: string
  path: string
}

const DAY = 24 * 3_600_000

function when(date: Date, now: Date): string {
  const midnight = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((midnight(date) - midnight(now)) / DAY)
  return days === 0 ? tr('Today') : days === 1 ? tr('Tomorrow') : tr('In {days} days', { days })
}

/** The closest to come. */
function first<T extends { scheduledAt: string }>(events: T[], now: Date): T | undefined {
  return events
    .filter((event) => new Date(event.scheduledAt) > now)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())[0]
}

/** What waits for the person, the most urgent first. */
export function nextUp(matches: PlannedMatch[], practices: PlannedPractice[], notes: ReviewNote[], now: Date): NextUp[] {
  const items: NextUp[] = []
  const coming = first(matches, now)
  if (coming) {
    items.push({
      title: tr('{teamName} vs {opponentName}', { teamName: coming.teamName, opponentName: coming.opponentName }),
      text: tr('{scheduledAt}, {format}. See what is ready and what is missing.', { scheduledAt: when(new Date(coming.scheduledAt), now), format: coming.format }),
      action: tr('Prepare this match'),
      path: `/teams/${coming.teamId}/matches/${coming.id}`,
    })
  }
  const practice = first(practices, now)
  if (practice) {
    items.push({
      title: practiceName(practice),
      text: `${when(new Date(practice.scheduledAt), now)}, ${practicePlace(practice)}. ${practice.answer ? tr('See the program and who comes.') : tr('Say if you come, and see the program.')}`,
      action: practice.answer ? tr('See the practice') : tr('Answer'),
      path: `/teams/${practice.teamId}/training/${practice.id}`,
    })
  }
  const waiting = notes.filter((note) => note.canReview && note.status === 'to_review').length
  if (waiting > 0) {
    items.push({
      title: trCount(waiting, '1 moment to review', '{count} moments to review'),
      text: tr('Your team left notes on your rounds. Each one opens the replay at the right time.'),
      action: tr('Review them'),
      path: '/review',
    })
  }
  return items
}
