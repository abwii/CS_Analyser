import { describe, expect, it } from 'vitest'
import type { Buy, DemoRound, KeyMoment, MatchReport, Side } from '../types'
import { countWins, describeRound, halves, teamName, turningPoints, winnerOf } from './matchReport'

function round(number: number, winner: Side, tTeamNumber: number, buys: [Buy, Buy] = ['full', 'full']): DemoRound {
  return {
    round: number,
    durationSeconds: 60,
    winner,
    endReason: 'bomb_defused',
    tTeamNumber,
    bomb: { site: 'A', plantedSeconds: 30, defusedSeconds: 60 },
    t: { buy: buys[0], equipment: 0, money: 0 },
    ct: { buy: buys[1], equipment: 0, money: 0 },
  }
}

const player = { id: '1', name: 'ace', kills: 0, deaths: 0, assists: 0, openingKills: 0, openingDeaths: 0, adr: null, kast: null, rating: null }

function report(rounds: DemoRound[]): MatchReport {
  return {
    mapName: 'de_nuke',
    playedAt: '2026-01-01T00:00:00Z',
    matchType: 'official',
    replay: true,
    sides: [
      { number: 2, score: 0, teams: [{ id: '1', name: 'Home', source: 'manual' }], players: [player] },
      { number: 3, score: 0, teams: [], players: [{ ...player, id: '2', name: 'bob' }] },
    ],
    rounds,
  }
}

describe('match report', () => {
  it('follows the teams when they change sides', () => {
    const rounds = [round(1, 't', 3), round(2, 'ct', 3), round(3, 't', 2)]
    expect(rounds.map(winnerOf)).toEqual([3, 2, 2])
    expect(halves(rounds).map((half) => half.length)).toEqual([2, 1])
    expect(countWins(rounds, 2)).toBe(2)
    expect(describeRound(rounds[1], { 2: 'Home', 3: 'Rivals' })).toBe('Round 2, Home won on CT, bomb defused on A')
  })

  it('names an untagged team after its best player', () => {
    expect(report([]).sides.map(teamName)).toEqual(['Home', 'Team of bob'])
  })

  it('tells where the match turned', () => {
    // Bob's team leads 1 to 0, then Home wins five rounds in a row, one of them an eco.
    const rounds = [
      round(1, 't', 3),
      round(2, 'ct', 3),
      round(3, 'ct', 3),
      round(4, 'ct', 3, ['full', 'eco']),
      round(5, 'ct', 3),
      round(6, 'ct', 3),
    ]
    const moment: KeyMoment = { kind: 'lost_advantage', round: 5, seconds: 40, side: 't', playerId: '', otherId: '', own: 5, against: 3, won: false, blindSeconds: 0 }
    expect(turningPoints(report(rounds), [moment, { ...moment, kind: 'clutch', side: 'ct', won: false }]).map(({ round, team, text }) => [round, team, text])).toEqual([
      [2, 2, 'Home won 5 rounds in a row, 2 to 6'],
      [3, 2, 'Home took the lead for good, 2 to 1'],
      [4, 2, 'Home won an eco against a full buy'],
      [5, 2, 'Team of bob lost a 5 against 3'],
    ])
  })

  it('says nothing of rounds whose teams are unknown', () => {
    const unknown = { ...round(1, 't', 2), tTeamNumber: null }
    expect(winnerOf(unknown)).toBeNull()
    expect(turningPoints(report([unknown]), [])).toEqual([])
  })
})
