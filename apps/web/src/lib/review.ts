import type { KeyMoment, KeyMomentKind, ReviewNote, ReviewStatus } from '../types'
import { SIDE_LABELS } from './rounds'

export const STATUS_LABELS: Record<ReviewStatus, string> = { to_review: 'To review', seen: 'Seen', fixed: 'Fixed' }

export const MOMENT_LABELS: Record<KeyMomentKind, string> = {
  clutch: 'Clutches',
  lost_advantage: 'Lost advantages',
  untraded_death: 'Untraded deaths',
  teamflash: 'Teamflashes',
}

/** Says what happened, in the words a note can start with. */
export function describeMoment(moment: KeyMoment, names: Record<string, string>): string {
  const player = names[moment.playerId] ?? moment.playerId
  const other = names[moment.otherId] ?? moment.otherId
  switch (moment.kind) {
    case 'clutch':
      return `${player} in a 1v${moment.against}, ${moment.won ? 'won' : 'lost'}`
    case 'lost_advantage':
      return `${SIDE_LABELS[moment.side]} lost a ${moment.own}v${moment.against}`
    case 'untraded_death':
      return `${player} died next to ${other}, not traded`
    case 'teamflash':
      return `${player} blinded ${other} for ${moment.blindSeconds.toFixed(1)}s`
  }
}

/** Notes that concern a player: their own, and those for the whole team. */
export function notesFor(notes: ReviewNote[], playerId: string): ReviewNote[] {
  return playerId === '' ? notes : notes.filter((note) => note.playerId === playerId || note.playerId === '')
}

export interface PlayerToReview {
  id: string
  name: string
  /** Notes of their own that are still to review. */
  open: number
}

export function playersToReview(notes: ReviewNote[]): PlayerToReview[] {
  const players = new Map<string, PlayerToReview>()
  for (const note of notes) {
    if (note.playerId === '') {
      continue
    }
    const player = players.get(note.playerId) ?? { id: note.playerId, name: note.playerName, open: 0 }
    player.open += note.status === 'to_review' ? 1 : 0
    players.set(note.playerId, player)
  }
  return [...players.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name))
}
