import { describe, expect, it } from 'vitest'
import { describeMap, preparationSteps } from './preparation'
import type { MatchPreparation } from '../types'

const empty = { matches: 0, wins: 0, losses: 0, draws: 0 }

function match(changes: Partial<MatchPreparation> = {}): MatchPreparation {
  return {
    id: '1',
    teamId: '1',
    teamName: 'Us',
    opponentId: '2',
    opponentName: 'Them',
    scheduledAt: '2026-06-01T19:00:00Z',
    format: 'BO1',
    vetoOrder: 'esl',
    startsVeto: true,
    maps: [],
    seasonId: '',
    role: 'captain',
    opponentRoster: 0,
    opponentMatches: 0,
    ownMatches: 0,
    wantedMatches: 5,
    mapPlans: [
      { mapName: 'de_nuke', own: { ...empty }, opponent: { matches: 3, wins: 2, losses: 1, draws: 0 }, edge: -10 },
      { mapName: 'de_mirage', own: { matches: 2, wins: 1, losses: 1, draws: 0 }, opponent: { ...empty }, edge: 5 },
    ],
    veto: null,
    instructions: [],
    played: [],
    ...changes,
  }
}

const before = new Date('2026-05-30T12:00:00Z')
const after = new Date('2026-06-02T12:00:00Z')
const statuses = (preparation: MatchPreparation, now = before) =>
  Object.fromEntries(preparationSteps(preparation, now).map((step) => [step.key, step.status]))
const detail = (preparation: MatchPreparation, key: string, now = before) =>
  preparationSteps(preparation, now).find((step) => step.key === key)?.detail ?? ''

describe('preparationSteps', () => {
  it('says what is missing on a new match', () => {
    expect(statuses(match())).toEqual({
      roster: 'todo',
      demos: 'todo',
      veto: 'todo',
      dossier: 'later',
      instructions: 'todo',
      debrief: 'later',
    })
    expect(detail(match(), 'roster')).toContain('At least 3 are needed')
    expect(detail(match({ opponentMatches: 2 }), 'demos')).toContain('Add 3 more')
    expect(detail(match(), 'instructions')).toContain('T and CT')
  })

  it('asks for a demo on the map that is played', () => {
    expect(statuses(match({ maps: ['de_nuke'] })).dossier).toBe('done')
    const unseen = match({ format: 'BO3', maps: ['de_nuke', 'de_mirage'] })
    expect(statuses(unseen).dossier).toBe('todo')
    expect(detail(unseen, 'dossier')).toContain('on Mirage')
  })

  it('closes the debrief once the demo is in and the instructions reviewed', () => {
    const played = [
      {
        demoId: '9',
        mapName: 'de_nuke',
        playedAt: '2026-06-01T19:00:00Z',
        ownScore: 13,
        opponentScore: 9,
        report: { expectedRounds: [], playedRounds: [], comparisons: [] },
      },
    ]
    const instruction = { side: 't', text: 'Fast B', followed: null } as const
    expect(statuses(match(), after).debrief).toBe('todo')
    expect(detail(match(), 'debrief', after)).toContain('Add the demo')
    expect(statuses(match({ played, instructions: [instruction] }), after).debrief).toBe('todo')
    expect(statuses(match({ played, instructions: [{ ...instruction, followed: false }] }), after).debrief).toBe('done')
  })
})

describe('describeMap', () => {
  it('tells the results of both teams', () => {
    expect(describeMap(match(), 'de_nuke')).toBe('You never played it, they won 2 of 3')
    expect(describeMap(match(), 'de_train')).toBe('')
  })
})
