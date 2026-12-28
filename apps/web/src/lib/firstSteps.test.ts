import { describe, expect, it } from 'vitest'
import type { Team } from '../types'
import { firstSteps } from './firstSteps'

const team = (id: string, change: Partial<Team> = {}): Team => ({ id, name: id, members: [], ownerTeamId: null, role: 'captain', example: false, ...change })
const done = (input: Parameters<typeof firstSteps>[0]) => firstSteps(input).map((step) => step.done)

describe('firstSteps', () => {
  it('starts with the team', () => {
    expect(done({ teams: [], canCreateTeams: true, demoCount: 0 })).toEqual([false, false, false, false])
    expect(firstSteps({ teams: [], canCreateTeams: true, demoCount: 0 })[0].title).toBe('Create your team')
    expect(firstSteps({ teams: [], canCreateTeams: false, demoCount: 0 })[0].title).toBe('Join your team')
  })

  it('does not take the example or an opponent for the team of the person', () => {
    const teams = [team('1', { role: 'visitor', example: true }), team('2', { ownerTeamId: '3' })]
    expect(done({ teams, canCreateTeams: false, demoCount: 0 })[0]).toBe(false)
  })

  it('ends on the result of the team', () => {
    const steps = firstSteps({ teams: [team('7', { members: ['1', '2', '3', '4', '5'], role: 'player' })], canCreateTeams: false, demoCount: 1 })
    expect(steps.map((step) => step.done)).toEqual([true, true, true, false])
    expect(steps[3].path).toBe('/teams/7')
  })
})
