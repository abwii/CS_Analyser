import type { HabitRule, OpeningExplorer, PlannedMatch, PlayerHabits, Strat, TeamMeasureId, Teamwork } from '../types'
import { quizPath } from './quiz'
import { suggestName } from './openings'
import { replayPath } from './replay'
import { MEASURES, percentOf } from './teamwork'
import { getLocale, tr } from './i18n'

export interface Drill {
  name: string
  minutes: number
  /** What to do, step by step. */
  how: string
}

/** Exercises for what a team does not do well. */
export const TEAM_DRILLS: Record<TeamMeasureId, Drill> = {
  openings: { name: tr('First contact in pairs'), minutes: 20, how: tr('Two attackers take one area against one defender, with one flash. Swap after each try. The second player enters as soon as the first one shoots.') },
  advantage: { name: tr('Finish 5 against 4'), minutes: 20, how: tr('Start rounds with one defender missing. No duel alone: every move is made by two, until the site is taken.') },
  disadvantage: { name: tr('Play 4 against 5'), minutes: 20, how: tr('Start rounds with one player missing. Give up space, regroup on one site and look for one kill with a trade.') },
  trades: { name: tr('Trades in pairs'), minutes: 20, how: tr('Two against one on one angle. The second player stands close enough to shoot within two seconds of the death. Count the trades out of 10, then swap.') },
  support: { name: tr('Move by two'), minutes: 15, how: tr('Walk the default of the map in pairs, and stop at each position: everyone names who can trade them. If nobody can, change the position.') },
  after_plant_a: { name: tr('After the plant on A'), minutes: 20, how: tr('Bomb planted on A, 3 against 3. Attackers choose crossfires before the timer starts, and nobody peeks alone.') },
  after_plant_b: { name: tr('After the plant on B'), minutes: 20, how: tr('Bomb planted on B, 3 against 3. Attackers choose crossfires before the timer starts, and nobody peeks alone.') },
  retake_a: { name: tr('Retake of A'), minutes: 20, how: tr('Bomb planted on A, 4 against 3. Wait for everyone, throw the grenades together, then enter from two sides at the same time.') },
  retake_b: { name: tr('Retake of B'), minutes: 20, how: tr('Bomb planted on B, 4 against 3. Wait for everyone, throw the grenades together, then enter from two sides at the same time.') },
  clutch_a: { name: tr('1 against 2 on A'), minutes: 15, how: tr('Bomb planted on A, 1 against 2. The player alone looks for one duel at a time and uses the timer. Everyone gets 5 tries.') },
  clutch_b: { name: tr('1 against 2 on B'), minutes: 15, how: tr('Bomb planted on B, 1 against 2. The player alone looks for one duel at a time and uses the timer. Everyone gets 5 tries.') },
  clutch_no_bomb: { name: tr('1 against 2 without a plant'), minutes: 15, how: tr('One player with the bomb against two defenders, 40 seconds left. Decide early: plant, or go for a duel. Everyone gets 5 tries.') },
  pistols: { name: tr('Pistol rounds'), minutes: 20, how: tr('Play the first round of each side 5 times, with the buys written before. Keep the version that wins most.') },
  conversion: { name: tr('Round after the pistol'), minutes: 15, how: tr('Bought weapons against pistols. Keep your distance, never go alone, and save the weapon if the round is lost.') },
  against_ecos: { name: tr('Against ecos'), minutes: 15, how: tr('Full buy against pistols that rush or stack. Hold long angles by two and do not chase.') },
  own_ecos: { name: tr('Our ecos'), minutes: 15, how: tr('Agree on two ecos per map: one stack and one rush, both with a plan for the first weapon picked up.') },
}

/** Exercises for what a player does not do well. */
export const PLAYER_DRILLS: Record<HabitRule, Drill> = {
  kast: { name: tr('Be useful every round'), minutes: 10, how: tr('In deathmatch, play next to someone and only take fights they can see. In matches, name before each round how you will help.') },
  damage: { name: tr('Aim and first bullets'), minutes: 15, how: tr('Ten minutes of rifle headshots only, then five of short sprays at 15 metres.') },
  survival: { name: tr('Leave after a shot'), minutes: 15, how: tr('In deathmatch, move to another position after each kill or miss. Never peek the same angle twice.') },
  trades: { name: tr('Stay in trade range'), minutes: 15, how: tr('With a teammate, take the usual positions of the map and move until each of you can answer the death of the other within two seconds.') },
  openings: { name: tr('First duels'), minutes: 15, how: tr('With a teammate who flashes, take the first angle of each map area 10 times. Without the flash, do not take it.') },
  setups: { name: tr('Three CT positions'), minutes: 10, how: tr('Prepare three positions on your site and write in which order you will use them.') },
  flashes: { name: tr('Flashes that reach'), minutes: 15, how: tr('On an empty server, learn 3 flashes for your main area with a teammate who says how long they were blind.') },
  flash_kills: { name: tr('Flash and go'), minutes: 15, how: tr('In pairs: one throws and counts down, the other peeks as it goes off. Ten times on each side.') },
  team_flashes: { name: tr('Call the flash'), minutes: 10, how: tr('Throw nothing without a call. Practise 3 flashes that go off behind your teammates.') },
  utility_damage: { name: tr('HE and molotovs'), minutes: 15, how: tr('Learn two HE and two molotovs for the areas the opponent crosses in the first 20 seconds.') },
  unused_utility: { name: tr('Throw before you fight'), minutes: 10, how: tr('Decide before the round when each grenade goes. No grenade left once the first contact is over.') },
  buys: { name: tr('Buy together'), minutes: 5, how: tr('Say your money at the end of each round and wait for the call. Drop a weapon when someone is short.') },
  stopping: { name: tr('Stop, then shoot'), minutes: 15, how: tr('In aim training, step out of cover, tap the opposite key to stop, and only then shoot. Two bullets at most, then move again.') },
}

export interface SessionBlock {
  title: string
  minutes: number
  /** Why it is in the session. */
  why: string
  steps: { text: string; path?: string }[]
}

/** The part of a session that names no strat. */
export const OUR_STRATS = tr('Our strats')

const MAX_TEAM_DRILLS = 2
const MAX_STARTS = 3

export interface SessionInput {
  teamId: string
  teamwork: Teamwork
  habits: { name: string; habits: PlayerHabits }[]
  match: PlannedMatch | null
  /** What the next opponent does on the map of the match, when it is known. */
  openings: OpeningExplorer | null
  opponentStrats: Strat[]
}

/** A practice session from the latest matches and the next opponent. */
export function buildSession({ teamId, teamwork, habits, match, openings, opponentStrats }: SessionInput): SessionBlock[] {
  const blocks: SessionBlock[] = []

  const personal = habits.flatMap(({ name, habits: { overall } }) => {
    const weakness = overall.find((verdict) => verdict.kind === 'bad')
    return weakness ? [{ text: `${name}: ${PLAYER_DRILLS[weakness.rule].name}. ${PLAYER_DRILLS[weakness.rule].how}` }] : []
  })
  if (personal.length > 0) {
    blocks.push({ title: tr('Warm up on your own'), minutes: 15, why: tr('One habit to change for each player.'), steps: personal })
  }

  for (const id of teamwork.weaknesses.slice(0, MAX_TEAM_DRILLS)) {
    const measure = teamwork.measures.find((candidate) => candidate.id === id)
    if (measure) {
      const drill = TEAM_DRILLS[id]
      const doubt = measure.sure ? '' : tr(', to confirm with more rounds')
      blocks.push({
        title: drill.name,
        minutes: drill.minutes,
        why: tr('{bad}: {measure}% ({count} of {of}), usually {usual}%{doubt}.', { bad: MEASURES[id].bad, measure: percentOf(measure), count: measure.count, of: measure.of, usual: measure.usual, doubt }),
        steps: [{ text: drill.how }],
      })
    }
  }

  if (match) {
    const starts: SessionBlock['steps'] = (openings?.groups ?? []).slice(0, MAX_STARTS).map((group) => {
      const typical = openings!.rounds[group.typical]
      const strat = opponentStrats.find((candidate) => candidate.id === group.stratId)
      const name = strat?.name ?? suggestName(group, typical)
      const answer = strat?.counter ? tr('Our answer: {counter}', { counter: strat.counter }) : tr('Watch the typical round and agree on an answer.')
      return { text: tr('{name}, seen {count} times. {answer}', { name, count: group.rounds.length, answer }), path: replayPath(typical.demoId, typical.round) }
    })
    if (openings?.rounds.some((round) => round.side === 't')) {
      starts.unshift({
        text: tr('Read ten of their attacks before the server opens, each player on their phone, then compare the scores.'),
        path: quizPath(match.opponentId, openings.mapName),
      })
    }
    blocks.push({
      title: tr('Against {opponentName}', { opponentName: match.opponentName }),
      minutes: 25,
      why: tr('Next match, {date}.', { date: new Date(match.scheduledAt).toLocaleDateString(getLocale()) }),
      steps:
        starts.length > 0
          ? [...starts, { text: tr('Half the team plays these starts, the other half answers.') }]
          : [{ text: tr('Open the preparation of the match: choose the maps, then add demos of this opponent.'), path: `/teams/${match.teamId}/matches/${match.id}` }],
    })
  }

  blocks.push({
    title: OUR_STRATS,
    minutes: 20,
    why: tr('A plan only works when each player knows their part.'),
    steps: [{ text: tr('Run three strats of the book without an opponent, until the grenades land on time.'), path: `/teams/${teamId}/strats` }],
  })
  return blocks
}
