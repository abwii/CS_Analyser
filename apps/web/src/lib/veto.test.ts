import { describe, expect, it } from 'vitest'
import type { VetoState } from '../types'
import { mapOutcome, mapsToPlay, outcomeText } from './veto'

const state: VetoState = {
  sessionId: 's',
  format: 'BO3',
  teamA: 'Home',
  teamB: 'Rivals',
  maps: ['de_ancient', 'de_cache', 'de_dust2', 'de_nuke'],
  availableMaps: ['de_nuke'],
  moves: [],
  currentTurn: '',
  history: [
    { team: 'Home', action: 'ban', map: 'de_ancient' },
    { team: 'Rivals', action: 'pick', map: 'de_dust2' },
    { team: 'Home', action: 'pick', map: 'de_cache' },
  ],
  deciderMap: 'de_nuke',
  completed: true,
}

describe('veto', () => {
  it('says what became of each map', () => {
    const texts = state.maps.map((map) => outcomeText(mapOutcome(state, map), state.format))
    expect(texts).toEqual(['Banned by Home', 'Map 2, picked by Home', 'Map 1, picked by Rivals', 'Map 3, decider'])
  })

  it('lists the maps to play in order', () => {
    expect(mapsToPlay(state)).toEqual(['de_dust2', 'de_cache', 'de_nuke'])
  })

  it('keeps the last map open until the veto is over', () => {
    expect(mapOutcome({ ...state, completed: false }, 'de_nuke')).toEqual({ kind: 'open' })
  })
})
