import type { Buy, DemoRound, KeyMoment, MatchReport, Side } from '../types'
import { SIDE_LABELS, formatRounds } from './rounds'
import { getLocale, tr } from './i18n'

/** Rounds won in a row from which a match changes hands. */
const STREAK = 4

/** The number of a team is the side it ended the match on, 2 for T and 3 for CT. */
export function teamOnSide(round: DemoRound, side: Side): number | null {
  if (round.tTeamNumber === null) {
    return null
  }
  return side === 't' ? round.tTeamNumber : 5 - round.tTeamNumber
}

export function sideOfTeam(round: DemoRound, team: number): Side | null {
  return round.tTeamNumber === null ? null : round.tTeamNumber === team ? 't' : 'ct'
}

export function winnerOf(round: DemoRound): number | null {
  return round.winner && teamOnSide(round, round.winner)
}

/** A team nobody tagged goes by its best player. */
export function teamName(side: MatchReport['sides'][number]): string {
  return side.teams[0]?.name ?? (side.players[0] ? tr('Team of {name}', { name: side.players[0].name }) : tr('Unknown team'))
}

export type RoundEnd = 'elimination' | 'exploded' | 'defused' | 'time'

/** How the winner took the round, null when the demo does not tell. */
export function roundEnd(round: DemoRound): RoundEnd | null {
  switch (round.endReason) {
    case 'bomb_exploded':
      return 'exploded'
    case 'bomb_defused':
      return 'defused'
    case 't_killed':
    case 'ct_killed':
      return 'elimination'
    case 'time_ran_out':
      return 'time'
    default:
      return null
  }
}

const END_TEXT: Record<RoundEnd, string> = {
  elimination: tr('everyone killed'),
  exploded: tr('bomb exploded'),
  defused: tr('bomb defused'),
  time: tr('time ran out'),
}

/** One sentence for a round, such as "Round 5, Home won on CT, bomb defused on A". */
export function describeRound(round: DemoRound, names: Record<number, string>): string {
  const winner = winnerOf(round)
  const end = roundEnd(round)
  const parts = [tr('Round {round}', { round: round.round })]
  if (winner && round.winner) {
    parts.push(tr('{team} won on {side}', { team: names[winner], side: SIDE_LABELS[round.winner] }))
  }
  if (end) {
    const site = (end === 'exploded' || end === 'defused') && round.bomb?.site ? tr(' on {site}', { site: round.bomb.site }) : ''
    parts.push(END_TEXT[end] + site)
  }
  return parts.join(', ')
}

export interface Economy {
  buy: Buy
  equipment: number
  money: number
}

export function economyOf(round: DemoRound, team: number): Economy | null {
  const side = sideOfTeam(round, team)
  return side && round[side]
}

/** Rounds of each half, split where the teams change sides. */
export function halves(rounds: DemoRound[]): DemoRound[][] {
  const result: DemoRound[][] = []
  for (const round of rounds) {
    const current = result[result.length - 1]
    if (current && current[0].tTeamNumber === round.tTeamNumber) {
      current.push(round)
    } else {
      result.push([round])
    }
  }
  return result
}

export function countWins(rounds: DemoRound[], team: number): number {
  return rounds.filter((round) => winnerOf(round) === team).length
}

export interface TurningPoint {
  /** Where to start watching. */
  round: number
  seconds?: number
  /** Team it went well for. */
  team: number
  text: string
}

/**
 * What decided the match, in order: the lead taken for good, the long series,
 * the full buys lost to a poorer team, the advantages and the clutches.
 */
export function turningPoints(report: MatchReport, moments: KeyMoment[]): TurningPoint[] {
  const names = Object.fromEntries(report.sides.map((side) => [side.number, teamName(side)]))
  const points: TurningPoint[] = []

  const score: Record<number, number> = { 2: 0, 3: 0 }
  let lead: { team: number; round: number; first: boolean; score: string } | undefined
  let streak = { team: 0, rounds: [] as number[] }
  const endStreak = () => {
    if (streak.rounds.length >= STREAK) {
      points.push({
        round: streak.rounds[0],
        team: streak.team,
        text: tr('{team} won {rounds} in a row, {first} to {last}', { team: names[streak.team], rounds: formatRounds(streak.rounds.length), first: streak.rounds[0], last: streak.rounds[streak.rounds.length - 1] }),
      })
    }
  }

  for (const round of report.rounds) {
    const winner = winnerOf(round)
    if (winner === null) {
      continue
    }
    const loser = 5 - winner
    score[winner]++
    if (score[winner] === score[loser] + 1 && lead?.team !== winner) {
      lead = { team: winner, round: round.round, first: score[loser] === 0, score: tr('{score} to {other}', { score: score[winner], other: score[loser] }) }
    }
    if (streak.team === winner) {
      streak.rounds.push(round.round)
    } else {
      endStreak()
      streak = { team: winner, rounds: [round.round] }
    }
    const won = economyOf(round, winner)
    const lost = economyOf(round, loser)
    if (won && lost?.buy === 'full' && won.buy === 'eco') {
      points.push({ round: round.round, team: winner, text: tr('{team} won an eco against a full buy', { team: names[winner] }) })
    }
  }
  endStreak()
  if (lead && score[lead.team] > score[5 - lead.team]) {
    points.push({ round: lead.round, team: lead.team, text: lead.first ? tr('{team} led from start to finish', { team: names[lead.team] }) : tr('{team} took the lead for good, {score}', { team: names[lead.team], score: lead.score }) })
  }

  const byNumber = new Map(report.rounds.map((round) => [round.round, round]))
  const players = Object.fromEntries(report.sides.flatMap((side) => side.players.map((player) => [player.id, player.name])))
  for (const moment of moments) {
    const round = byNumber.get(moment.round)
    const team = round && teamOnSide(round, moment.side)
    if (!team) {
      continue
    }
    if (moment.kind === 'lost_advantage') {
      points.push({ round: moment.round, seconds: moment.seconds, team: 5 - team, text: tr('{team} lost a {own} against {against}', { team: names[team], own: moment.own, against: moment.against }) })
    } else if (moment.kind === 'clutch' && moment.won) {
      points.push({ round: moment.round, seconds: moment.seconds, team, text: tr('{player} won a 1 against {against} for {team}', { player: players[moment.playerId] ?? tr('A player'), against: moment.against, team: names[team] }) })
    }
  }
  return points.sort((a, b) => a.round - b.round || (a.seconds ?? 0) - (b.seconds ?? 0))
}

export function formatDollars(amount: number): string {
  return `$${amount.toLocaleString(getLocale())}`
}
