import type { KeyMoment, KeyMomentKind, ReviewNote, ReviewStatus } from '../types'
import { SIDE_LABELS } from './rounds'
import { tr } from './i18n'

export const STATUS_LABELS: Record<ReviewStatus, string> = { to_review: tr('To review'), seen: tr('Seen'), fixed: tr('Fixed') }

export const MOMENT_LABELS: Record<KeyMomentKind, string> = {
  clutch: tr('Clutches'),
  lost_advantage: tr('Lost advantages'),
  untraded_death: tr('Untraded deaths'),
  teamflash: tr('Teamflashes'),
}

/** Says what happened, in the words a note can start with. */
export function describeMoment(moment: KeyMoment, names: Record<string, string>): string {
  const player = names[moment.playerId] ?? moment.playerId
  const other = names[moment.otherId] ?? moment.otherId
  switch (moment.kind) {
    case 'clutch':
      return tr(moment.won ? '{player} in a 1v{against}, won' : '{player} in a 1v{against}, lost', { player, against: moment.against })
    case 'lost_advantage':
      return tr('{side} lost a {own}v{against}', { side: SIDE_LABELS[moment.side], own: moment.own, against: moment.against })
    case 'untraded_death':
      return tr('{player} died next to {other}, not traded', { player, other })
    case 'teamflash':
      return tr('{player} blinded {other} for {blindSeconds}s', { player, other, blindSeconds: moment.blindSeconds.toFixed(1) })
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
