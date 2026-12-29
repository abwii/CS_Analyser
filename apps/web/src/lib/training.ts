import type { HabitRule, OpeningExplorer, PlannedMatch, PlayerHabits, Strat, TeamMeasureId, Teamwork } from '../types'
import { quizPath } from './quiz'
import { suggestName } from './openings'
import { replayPath } from './replay'
import { MEASURES, percentOf } from './teamwork'

export interface Drill {
  name: string
  minutes: number
  /** What to do, step by step. */
  how: string
}

/** Exercises for what a team does not do well. */
export const TEAM_DRILLS: Record<TeamMeasureId, Drill> = {
  openings: { name: 'First contact in pairs', minutes: 20, how: 'Two attackers take one area against one defender, with one flash. Swap after each try. The second player enters as soon as the first one shoots.' },
  advantage: { name: 'Finish 5 against 4', minutes: 20, how: 'Start rounds with one defender missing. No duel alone: every move is made by two, until the site is taken.' },
  disadvantage: { name: 'Play 4 against 5', minutes: 20, how: 'Start rounds with one player missing. Give up space, regroup on one site and look for one kill with a trade.' },
  trades: { name: 'Trades in pairs', minutes: 20, how: 'Two against one on one angle. The second player stands close enough to shoot within two seconds of the death. Count the trades out of 10, then swap.' },
  support: { name: 'Move by two', minutes: 15, how: 'Walk the default of the map in pairs, and stop at each position: everyone names who can trade them. If nobody can, change the position.' },
  after_plant_a: { name: 'After the plant on A', minutes: 20, how: 'Bomb planted on A, 3 against 3. Attackers choose crossfires before the timer starts, and nobody peeks alone.' },
  after_plant_b: { name: 'After the plant on B', minutes: 20, how: 'Bomb planted on B, 3 against 3. Attackers choose crossfires before the timer starts, and nobody peeks alone.' },
  retake_a: { name: 'Retake of A', minutes: 20, how: 'Bomb planted on A, 4 against 3. Wait for everyone, throw the grenades together, then enter from two sides at the same time.' },
  retake_b: { name: 'Retake of B', minutes: 20, how: 'Bomb planted on B, 4 against 3. Wait for everyone, throw the grenades together, then enter from two sides at the same time.' },
  clutch_a: { name: '1 against 2 on A', minutes: 15, how: 'Bomb planted on A, 1 against 2. The player alone looks for one duel at a time and uses the timer. Everyone gets 5 tries.' },
  clutch_b: { name: '1 against 2 on B', minutes: 15, how: 'Bomb planted on B, 1 against 2. The player alone looks for one duel at a time and uses the timer. Everyone gets 5 tries.' },
  clutch_no_bomb: { name: '1 against 2 without a plant', minutes: 15, how: 'One player with the bomb against two defenders, 40 seconds left. Decide early: plant, or go for a duel. Everyone gets 5 tries.' },
  pistols: { name: 'Pistol rounds', minutes: 20, how: 'Play the first round of each side 5 times, with the buys written before. Keep the version that wins most.' },
  conversion: { name: 'Round after the pistol', minutes: 15, how: 'Bought weapons against pistols. Keep your distance, never go alone, and save the weapon if the round is lost.' },
  against_ecos: { name: 'Against ecos', minutes: 15, how: 'Full buy against pistols that rush or stack. Hold long angles by two and do not chase.' },
  own_ecos: { name: 'Our ecos', minutes: 15, how: 'Agree on two ecos per map: one stack and one rush, both with a plan for the first weapon picked up.' },
}

/** Exercises for what a player does not do well. */
export const PLAYER_DRILLS: Record<HabitRule, Drill> = {
  kast: { name: 'Be useful every round', minutes: 10, how: 'In deathmatch, play next to someone and only take fights they can see. In matches, name before each round how you will help.' },
  damage: { name: 'Aim and first bullets', minutes: 15, how: 'Ten minutes of rifle headshots only, then five of short sprays at 15 metres.' },
  survival: { name: 'Leave after a shot', minutes: 15, how: 'In deathmatch, move to another position after each kill or miss. Never peek the same angle twice.' },
  trades: { name: 'Stay in trade range', minutes: 15, how: 'With a teammate, take the usual positions of the map and move until each of you can answer the death of the other within two seconds.' },
  openings: { name: 'First duels', minutes: 15, how: 'With a teammate who flashes, take the first angle of each map area 10 times. Without the flash, do not take it.' },
  setups: { name: 'Three CT positions', minutes: 10, how: 'Prepare three positions on your site and write in which order you will use them.' },
  flashes: { name: 'Flashes that reach', minutes: 15, how: 'On an empty server, learn 3 flashes for your main area with a teammate who says how long they were blind.' },
  flash_kills: { name: 'Flash and go', minutes: 15, how: 'In pairs: one throws and counts down, the other peeks as it goes off. Ten times on each side.' },
  team_flashes: { name: 'Call the flash', minutes: 10, how: 'Throw nothing without a call. Practise 3 flashes that go off behind your teammates.' },
  utility_damage: { name: 'HE and molotovs', minutes: 15, how: 'Learn two HE and two molotovs for the areas the opponent crosses in the first 20 seconds.' },
  unused_utility: { name: 'Throw before you fight', minutes: 10, how: 'Decide before the round when each grenade goes. No grenade left once the first contact is over.' },
  buys: { name: 'Buy together', minutes: 5, how: 'Say your money at the end of each round and wait for the call. Drop a weapon when someone is short.' },
  stopping: { name: 'Stop, then shoot', minutes: 15, how: 'In aim training, step out of cover, tap the opposite key to stop, and only then shoot. Two bullets at most, then move again.' },
}

export interface SessionBlock {
  title: string
  minutes: number
  /** Why it is in the session. */
  why: string
  steps: { text: string; path?: string }[]
}

/** The part of a session that names no strat. */
export const OUR_STRATS = 'Our strats'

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
    blocks.push({ title: 'Warm up on your own', minutes: 15, why: 'One habit to change for each player.', steps: personal })
  }

  for (const id of teamwork.weaknesses.slice(0, MAX_TEAM_DRILLS)) {
    const measure = teamwork.measures.find((candidate) => candidate.id === id)
    if (measure) {
      const drill = TEAM_DRILLS[id]
      const doubt = measure.sure ? '' : ', to confirm with more rounds'
      blocks.push({
        title: drill.name,
        minutes: drill.minutes,
        why: `${MEASURES[id].bad}: ${percentOf(measure)}% (${measure.count} of ${measure.of}), usually ${measure.usual}%${doubt}.`,
        steps: [{ text: drill.how }],
      })
    }
  }

  if (match) {
    const starts: SessionBlock['steps'] = (openings?.groups ?? []).slice(0, MAX_STARTS).map((group) => {
      const typical = openings!.rounds[group.typical]
      const strat = opponentStrats.find((candidate) => candidate.id === group.stratId)
      const name = strat?.name ?? suggestName(group, typical)
      const answer = strat?.counter ? `Our answer: ${strat.counter}` : 'Watch the typical round and agree on an answer.'
      return { text: `${name}, seen ${group.rounds.length} times. ${answer}`, path: replayPath(typical.demoId, typical.round) }
    })
    if (openings?.rounds.some((round) => round.side === 't')) {
      starts.unshift({
        text: 'Read ten of their attacks before the server opens, each player on their phone, then compare the scores.',
        path: quizPath(match.opponentId, openings.mapName),
      })
    }
    blocks.push({
      title: `Against ${match.opponentName}`,
      minutes: 25,
      why: `Next match, ${new Date(match.scheduledAt).toLocaleDateString()}.`,
      steps:
        starts.length > 0
          ? [...starts, { text: 'Half the team plays these starts, the other half answers.' }]
          : [{ text: 'Open the preparation of the match: choose the maps, then add demos of this opponent.', path: `/teams/${match.teamId}/matches/${match.id}` }],
    })
  }

  blocks.push({
    title: OUR_STRATS,
    minutes: 20,
    why: 'A plan only works when each player knows their part.',
    steps: [{ text: 'Run three strats of the book without an opponent, until the grenades land on time.', path: `/teams/${teamId}/strats` }],
  })
  return blocks
}
