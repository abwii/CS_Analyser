import type { PlannedMatch, ReviewNote } from '../types'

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
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`
}

/** What waits for the person, the most urgent first. */
export function nextUp(matches: PlannedMatch[], notes: ReviewNote[], now: Date): NextUp[] {
  const items: NextUp[] = []
  const coming = matches
    .filter((match) => new Date(match.scheduledAt) > now)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())[0]
  if (coming) {
    items.push({
      title: `${coming.teamName} vs ${coming.opponentName}`,
      text: `${when(new Date(coming.scheduledAt), now)}, ${coming.format}. See what is ready and what is missing.`,
      action: 'Prepare this match',
      path: `/teams/${coming.teamId}/matches/${coming.id}`,
    })
  }
  const waiting = notes.filter((note) => note.canReview && note.status === 'to_review').length
  if (waiting > 0) {
    items.push({
      title: waiting === 1 ? '1 moment to review' : `${waiting} moments to review`,
      text: 'Your team left notes on your rounds. Each one opens the replay at the right time.',
      action: 'Review them',
      path: '/review',
    })
  }
  return items
}
