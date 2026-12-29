import { describe, expect, it } from 'vitest'
import { teamTabs } from './teamTabs'

const active = (ownerTeamId: string | null, path: string) => teamTabs({ id: '7', ownerTeamId }, path).filter((tab) => tab.active)

describe('teamTabs', () => {
  it('marks the page that is open', () => {
    expect(active(null, '/teams/7')).toEqual([{ label: 'Our game', path: '/teams/7', active: true }])
    expect(active(null, '/teams/7/strats/12')[0].label).toBe('Strat book')
  })

  it('keeps the dossier, the openings and the duels under the scouting page', () => {
    expect(active('1', '/teams/7/dossier/de_nuke')[0].label).toBe('What to expect')
    expect(active('1', '/teams/7/openings/de_nuke')[0].label).toBe('What to expect')
    expect(active('1', '/teams/7/duels/de_nuke')[0].label).toBe('What to expect')
    expect(active('1', '/teams/7/grenades/de_nuke')[0].label).toBe('What to expect')
    expect(active(null, '/teams/7/grenades/de_nuke')[0].label).toBe('Grenades')
    expect(active('1', '/teams/7/quiz/de_nuke')[0].label).toBe('What to expect')
    expect(active(null, '/teams/7/quiz/de_nuke')[0].label).toBe('Training')
  })

  it('has neither training nor seasons for an opponent', () => {
    const labels = (ownerTeamId: string | null) => teamTabs({ id: '7', ownerTeamId }, '/teams/7').map((tab) => tab.label)
    expect(labels(null)).toEqual(expect.arrayContaining(['Training', 'Seasons']))
    expect(labels('1').filter((label) => label === 'Training' || label === 'Seasons')).toEqual([])
  })
})
