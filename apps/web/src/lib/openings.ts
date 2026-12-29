import type { ExploredRound, RoundGroup, RoundShare, Side } from '../types'
import { formatCallout } from './rounds'
import { tr } from './i18n'

export interface RoundFilters {
  side: Side
  /** Empty for any buy. */
  buy: string
  /** Name of a team, empty for all. */
  opponent: string
  /** Number of the latest matches to keep, 0 for all. */
  matches: number
  score: '' | 'ahead' | 'level' | 'behind'
  after: '' | 'won' | 'lost'
}

/** A choice of the team, with what came next. Rounds are positions in the list of the explorer. */
export interface Branch {
  key: string
  label: string
  rounds: number[]
  next: Branch[]
}

const PARTS: Record<string, string> = { a: tr('Towards A'), mid: tr('Through the middle'), b: tr('Towards B'), spread: tr('Spread over the map') }

function startLabel(round: ExploredRound): string {
  if (!round.start) {
    return tr('Start unknown')
  }
  if (round.side === 't') {
    return PARTS[round.start] ?? round.start
  }
  const [a, middle, b] = round.start.split('-')
  return tr('{a} on A, {middle} in the middle, {b} on B', { a, middle, b })
}

function spaceLabel(round: ExploredRound): string {
  if (round.side === 't') {
    return round.space ? tr('Takes {place}', { place: formatCallout(round.space) }) : tr('Takes no space')
  }
  return round.space ? tr('First duel at {place}', { place: formatCallout(round.space) }) : tr('No early duel')
}

function finishLabel(round: ExploredRound): string {
  if (!round.finish) {
    return round.side === 't' ? tr('Never gets to a site') : tr('No site attacked')
  }
  if (round.side === 'ct') {
    return tr('Attacked on {finish}', { finish: round.finish })
  }
  return round.rotated ? tr('Rotates to {finish}', { finish: round.finish }) : tr('Ends on {finish}', { finish: round.finish })
}

const STEPS = [startLabel, spaceLabel, finishLabel]

/** Positions of the rounds that pass the filters. */
export function filterRounds(rounds: ExploredRound[], filters: RoundFilters): number[] {
  const matches = [...new Map(rounds.map((round) => [round.demoId, round.playedAt]))].sort((a, b) => b[1].localeCompare(a[1]))
  const latest = new Set((filters.matches ? matches.slice(0, filters.matches) : matches).map(([demoId]) => demoId))
  return rounds.flatMap((round, position) => {
    const lead = Math.sign(round.ownScore - round.enemyScore)
    const kept =
      round.side === filters.side &&
      (!filters.buy || round.buy === filters.buy) &&
      (!filters.opponent || round.opponent === filters.opponent) &&
      latest.has(round.demoId) &&
      (!filters.score || lead === { ahead: 1, level: 0, behind: -1 }[filters.score]) &&
      (!filters.after || round.after === filters.after)
    return kept ? [position] : []
  })
}

/** The most played choice first, then what followed it. */
export function buildTree(rounds: ExploredRound[], positions: number[], depth = 0, parent = ''): Branch[] {
  const label = STEPS[depth]
  if (!label) {
    return []
  }
  const branches = new Map<string, number[]>()
  for (const position of positions) {
    const name = label(rounds[position])
    branches.set(name, [...(branches.get(name) ?? []), position])
  }
  return [...branches]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([name, played]) => {
      const key = `${parent}/${name}`
      return { key, label: name, rounds: played, next: buildTree(rounds, played, depth + 1, key) }
    })
}

/** Where the rounds went, whatever came before. */
export function endings(rounds: ExploredRound[], positions: number[]): Branch[] {
  return ['A', 'B', ''].flatMap((site) => {
    const ended = positions.filter((position) => rounds[position].finish === site)
    return ended.length > 0 ? [{ key: site, label: site || tr('No site'), rounds: ended, next: [] }] : []
  })
}

/** A name for rounds that look alike, from the most typical one. */
export function suggestName(group: RoundGroup, typical: ExploredRound): string {
  if (typical.side === 'ct') {
    return typical.start ? `${group.name} ${typical.start}` : group.name
  }
  return typical.space ? tr('{name} from {place}', { name: group.name, place: formatCallout(typical.space) }) : group.name
}

/** Same rule as the API: no percentage under the minimum sample. */
export function shareOf(rounds: number[], of: number, minSample: number): RoundShare {
  return { rounds, of, percent: of < minSample ? null : Math.round((100 * rounds.length) / of) }
}

/** Strats recognised in some rounds, most played first. */
export function stratsPlayed(rounds: ExploredRound[], positions: number[]): { stratId: string; rounds: number }[] {
  const counts = new Map<string, number>()
  for (const position of positions) {
    const { stratId } = rounds[position]
    if (stratId) {
      counts.set(stratId, (counts.get(stratId) ?? 0) + 1)
    }
  }
  return [...counts].map(([stratId, played]) => ({ stratId, rounds: played })).sort((a, b) => b.rounds - a.rounds)
}
