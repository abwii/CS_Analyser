import { formatMapName } from './rounds'
import type { MatchPreparation } from '../types'

export type StepKey = 'roster' | 'demos' | 'veto' | 'dossier' | 'instructions' | 'debrief'

export interface PreparationStep {
  key: StepKey
  title: string
  /** `later` is a step that cannot start yet. */
  status: 'done' | 'todo' | 'later'
  /** What is there, or what is missing and why it matters. */
  detail: string
}

/** Players of a side needed to recognise a team in a demo. */
const RECOGNISED_ROSTER = 3
const FULL_ROSTER = 5

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

/** What is done and what is missing before, then after a match. */
export function preparationSteps(match: MatchPreparation, now: Date): PreparationStep[] {
  const opponent = match.opponentName
  const started = new Date(match.scheduledAt) <= now
  const steps: PreparationStep[] = []

  const roster = match.opponentRoster
  steps.push({
    key: 'roster',
    title: 'Opponent roster',
    status: roster >= FULL_ROSTER ? 'done' : 'todo',
    detail:
      roster >= FULL_ROSTER
        ? `${plural(roster, 'player')} known`
        : roster >= RECOGNISED_ROSTER
          ? `${roster} of ${FULL_ROSTER} players known. That is enough to recognise ${opponent} in a demo, but add the others so that none is missed.`
          : `${roster} of ${FULL_ROSTER} players known. At least ${RECOGNISED_ROSTER} are needed to recognise ${opponent} in a demo.`,
  })

  const missing = match.wantedMatches - match.opponentMatches
  steps.push({
    key: 'demos',
    title: 'Demos of the opponent',
    status: missing <= 0 ? 'done' : 'todo',
    detail:
      missing <= 0
        ? `${match.opponentMatches} matches available`
        : `${match.opponentMatches} of ${match.wantedMatches} matches. Add ${missing} more: with fewer, what ${opponent} does may only be chance.`,
  })

  const known = match.maps.length > 0
  const mapNames = match.maps.map(formatMapName).join(', ')
  steps.push({
    key: 'veto',
    title: 'Maps and veto',
    status: known ? 'done' : 'todo',
    detail: known
      ? `Playing ${mapNames}`
      : 'The map is not known yet. Follow the plan during the veto, then choose the map here to open its dossier.',
  })

  const recorded = (map: string) => (match.mapPlans.find((plan) => plan.mapName === map)?.opponent.matches ?? 0) > 0
  const unseen = match.maps.filter((map) => !recorded(map))
  steps.push({
    key: 'dossier',
    title: 'Opponent dossier',
    status: !known ? 'later' : unseen.length > 0 ? 'todo' : 'done',
    detail: !known
      ? 'Comes with the map. The dossiers of all their maps can be read before.'
      : unseen.length > 0
        ? `No demo of ${opponent} on ${unseen.map(formatMapName).join(', ')}: add one to know how they play it.`
        : `Ready for ${mapNames}`,
  })

  const sides = (['t', 'ct'] as const).filter((side) => !match.instructions.some((instruction) => instruction.side === side))
  steps.push({
    key: 'instructions',
    title: 'Instructions',
    status: sides.length === 0 ? 'done' : 'todo',
    detail:
      sides.length === 0
        ? `${plural(match.instructions.length, 'instruction')} shared with the team`
        : `Nothing yet for the ${sides.map((side) => side.toUpperCase()).join(' and ')} side. Up to three per side: more would not be remembered.`,
  })

  const reviewed = match.instructions.length > 0 && match.instructions.every((instruction) => instruction.followed !== null)
  steps.push({
    key: 'debrief',
    title: 'Debrief',
    status: !started && match.played.length === 0 ? 'later' : match.played.length > 0 && reviewed ? 'done' : 'todo',
    detail:
      match.played.length === 0
        ? started
          ? 'Add the demo of the match and give it the date of the match: it will show up here.'
          : 'After the match, its demo is compared with the plan.'
        : reviewed
          ? 'Match compared with the plan'
          : 'The demo is in. Say which instructions were followed.',
  })
  return steps
}

/** Why a map is banned or picked, from the results of both teams. */
export function describeMap(match: MatchPreparation, mapName: string): string {
  const plan = match.mapPlans.find((map) => map.mapName === mapName)
  if (!plan) {
    return ''
  }
  const tell = (record: { matches: number; wins: number }) => (record.matches === 0 ? 'never played it' : `won ${record.wins} of ${record.matches}`)
  return `You ${tell(plan.own)}, they ${tell(plan.opponent)}`
}
