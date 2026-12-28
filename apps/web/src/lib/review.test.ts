import { describe, expect, it } from 'vitest'
import type { KeyMoment, ReviewNote } from '../types'
import { describeMoment, notesFor, playersToReview } from './review'

const moment: KeyMoment = {
  kind: 'clutch',
  round: 3,
  seconds: 40,
  side: 'ct',
  playerId: '1',
  otherId: '',
  own: 1,
  against: 3,
  won: false,
  blindSeconds: 0,
}

function note(id: string, playerId: string, status: ReviewNote['status'] = 'to_review'): ReviewNote {
  return {
    id,
    teamId: '1',
    teamName: 'Us',
    demoId: '1',
    mapName: 'de_nuke',
    playedAt: '',
    round: 1,
    seconds: 0,
    authorName: '',
    playerId,
    playerName: `player ${playerId}`,
    text: '',
    shapes: [],
    status,
    createdAt: '',
    canReview: true,
    canDelete: true,
  }
}

describe('describeMoment', () => {
  const names = { 1: 'One', 2: 'Two' }

  it('names the players', () => {
    expect(describeMoment(moment, names)).toBe('One in a 1v3, lost')
    expect(describeMoment({ ...moment, kind: 'untraded_death', otherId: '2' }, names)).toBe('One died next to Two, not traded')
    expect(describeMoment({ ...moment, kind: 'teamflash', otherId: '2', blindSeconds: 2.44 }, names)).toBe('One blinded Two for 2.4s')
  })

  it('speaks of the side when it is about the team', () => {
    expect(describeMoment({ ...moment, kind: 'lost_advantage', playerId: '', own: 5, against: 3 }, names)).toBe('CT lost a 5v3')
  })
})

describe('the list of a player', () => {
  const notes = [note('a', '1'), note('b', ''), note('c', '2', 'fixed'), note('d', '2'), note('e', '1')]

  it('holds the notes for the whole team too', () => {
    expect(notesFor(notes, '2').map(({ id }) => id)).toEqual(['b', 'c', 'd'])
    expect(notesFor(notes, '')).toHaveLength(5)
  })

  it('counts what is left to review', () => {
    expect(playersToReview(notes).map(({ id, open }) => [id, open])).toEqual([
      ['1', 2],
      ['2', 1],
    ])
  })
})
