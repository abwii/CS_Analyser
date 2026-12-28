import { describe, expect, it } from 'vitest'
import type { ExploredRound } from '../types'
import { buildTree, endings, filterRounds, shareOf, stratsPlayed, suggestName } from './openings'
import type { RoundFilters } from './openings'

const round = (change: Partial<ExploredRound> = {}): ExploredRound => ({
  demoId: '1',
  round: 1,
  playedAt: '2026-01-01T00:00:00Z',
  matchType: 'official',
  side: 't',
  buy: 'full',
  enemyBuy: 'full',
  won: true,
  durationSeconds: 60,
  start: 'a',
  space: 'LongDoors',
  finish: 'A',
  rotated: false,
  opponent: '',
  ownScore: 0,
  enemyScore: 0,
  after: '',
  stratId: '',
  ...change,
})

const everything: RoundFilters = { side: 't', buy: '', opponent: '', matches: 0, score: '', after: '' }

describe('filterRounds', () => {
  const rounds = [
    round(),
    round({ buy: 'eco', ownScore: 3, enemyScore: 1, after: 'won' }),
    round({ side: 'ct' }),
    round({ demoId: '2', playedAt: '2026-02-01T00:00:00Z', opponent: 'Rivals', enemyScore: 2, after: 'lost' }),
  ]

  it('keeps what every filter accepts', () => {
    expect(filterRounds(rounds, everything)).toEqual([0, 1, 3])
    expect(filterRounds(rounds, { ...everything, buy: 'full' })).toEqual([0, 3])
    expect(filterRounds(rounds, { ...everything, opponent: 'Rivals' })).toEqual([3])
    expect(filterRounds(rounds, { ...everything, matches: 1 })).toEqual([3])
    expect(filterRounds(rounds, { ...everything, score: 'ahead' })).toEqual([1])
    expect(filterRounds(rounds, { ...everything, score: 'level' })).toEqual([0])
    expect(filterRounds(rounds, { ...everything, after: 'lost', score: 'behind' })).toEqual([3])
  })
})

describe('buildTree', () => {
  it('follows the round from the start to the site', () => {
    const rounds = [round({ finish: 'B', rotated: true }), round(), round(), round({ start: 'spread', space: '', finish: '' })]
    const tree = buildTree(rounds, [0, 1, 2, 3])
    expect(tree.map((branch) => [branch.label, branch.rounds])).toEqual([
      ['Towards A', [0, 1, 2]],
      ['Spread over the map', [3]],
    ])
    expect(tree[0].next[0].label).toBe('Takes Long Doors')
    expect(tree[0].next[0].next.map((branch) => branch.label)).toEqual(['Ends on A', 'Rotates to B'])
    expect(tree[1].next[0].next[0].label).toBe('Never gets to a site')
  })

  it('reads the setup of the CT side', () => {
    const [setup] = buildTree([round({ side: 'ct', start: '2-1-2', space: 'Middle', finish: 'B' })], [0])
    expect(setup.label).toBe('2 on A, 1 in the middle, 2 on B')
    expect(setup.next[0].label).toBe('First duel at Middle')
    expect(setup.next[0].next[0].label).toBe('Attacked on B')
  })
})

it('tells where rounds end', () => {
  const rounds = [round({ finish: '' }), round({ finish: 'B' }), round({ finish: 'B', start: 'b' })]
  expect(endings(rounds, [0, 1, 2]).map((ending) => [ending.label, ending.rounds])).toEqual([
    ['B', [1, 2]],
    ['No site', [0]],
  ])
})

it('names a group after its typical round', () => {
  const group = { side: 't' as const, buy: 'full' as const, rounds: [0], typical: 0, name: 'A default', stratId: '' }
  expect(suggestName(group, round())).toBe('A default from Long Doors')
  expect(suggestName({ ...group, name: 'CT setup' }, round({ side: 'ct', start: '2-1-2' }))).toBe('CT setup 2-1-2')
})

it('gives no percentage on a small sample', () => {
  expect(shareOf([1, 2], 4, 5).percent).toBeNull()
  expect(shareOf([1, 2], 6, 5).percent).toBe(33)
})

it('counts the strats of a branch', () => {
  const rounds = [round({ stratId: '7' }), round(), round({ stratId: '8' }), round({ stratId: '7' })]
  expect(stratsPlayed(rounds, [0, 1, 2, 3])).toEqual([
    { stratId: '7', rounds: 2 },
    { stratId: '8', rounds: 1 },
  ])
})
