import { describe, expect, it } from 'vitest'
import type { WeaponLine, WeaponReport, WeaponTally } from '../types'
import { describeWeapons, formatShare } from './weaponReport'

const tally = (won: number, lost: number): WeaponTally => ({ kills: won, headshots: 0, won, lost })
const line = (id: string, now: WeaponTally, rest: Partial<WeaponLine> = {}): WeaponLine => ({
  id, now, before: tally(0, 0), mates: tally(0, 0), vsBefore: '', vsMates: '', wonRounds: [], lostRounds: [], ...rest,
})
const report = (rest: Partial<WeaponReport>): WeaponReport => ({
  minSample: 20, matches: 10, beforeMatches: 10, duelMatches: 10, groups: [], mostLost: '', weakest: '', rounds: [], ...rest,
})

describe('describeWeapons', () => {
  it('names the weapon that loses the most and what changed', () => {
    const rifle = line('ak47', tally(20, 40))
    const sentences = describeWeapons(
      report({
        mostLost: 'ak47',
        weakest: 'ak47',
        groups: [
          { ...line('all', tally(50, 50)), id: 'all', weapons: [rifle], distances: [] },
          { ...line('rifle', tally(20, 40), { mates: tally(60, 40), vsMates: 'worse' }), id: 'rifle', weapons: [rifle], distances: [] },
          { ...line('none', tally(0, 6)), id: 'none', weapons: [], distances: [] },
        ],
      }),
    )
    expect(sentences).toEqual([
      'Most duels are lost with the AK-47: 40 lost and 20 won.',
      'The AK-47 is the weak point: 33% of 60 duels won, clearly less than with the rest.',
      'Rifles: worse than teammates (33% of 60 duels won, against 60% of 100).',
      '6 deaths with a knife, a grenade or the bomb in hand.',
    ])
  })

  it('concludes nothing from little', () => {
    const groups = [{ ...line('all', tally(3, 4)), id: 'all' as const, weapons: [], distances: [] }]
    expect(describeWeapons(report({ groups }))).toEqual(['No weapon has the 20 duels it takes to tell. Add matches or look further back.'])
    expect(describeWeapons(report({ groups, duelMatches: 0 }))).toEqual([])
    expect(formatShare(3, 7, 20)).toBe('≈ 43%')
    expect(formatShare(1, 1, 20)).toBe('1 of 1')
    expect(formatShare(10, 40, 20)).toBe('25%')
  })
})
