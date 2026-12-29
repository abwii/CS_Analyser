import { formatMapName } from './rounds'
import type { MatchPreparation } from '../types'
import { tr, trCount } from './i18n'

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

/** What is done and what is missing before, then after a match. */
export function preparationSteps(match: MatchPreparation, now: Date): PreparationStep[] {
  const opponent = match.opponentName
  const started = new Date(match.scheduledAt) <= now
  const steps: PreparationStep[] = []

  const roster = match.opponentRoster
  steps.push({
    key: 'roster',
    title: tr('Opponent roster'),
    status: roster >= FULL_ROSTER ? 'done' : 'todo',
    detail:
      roster >= FULL_ROSTER
        ? trCount(roster, '1 player known', '{count} players known')
        : roster >= RECOGNISED_ROSTER
          ? tr('{roster} of {FULL_ROSTER} players known. That is enough to recognise {opponent} in a demo, but add the others so that none is missed.', { roster, FULL_ROSTER, opponent })
          : tr('{roster} of {FULL_ROSTER} players known. At least {RECOGNISED_ROSTER} are needed to recognise {opponent} in a demo.', { roster, FULL_ROSTER, RECOGNISED_ROSTER, opponent }),
  })

  const missing = match.wantedMatches - match.opponentMatches
  steps.push({
    key: 'demos',
    title: tr('Demos of the opponent'),
    status: missing <= 0 ? 'done' : 'todo',
    detail:
      missing <= 0
        ? tr('{opponentMatches} matches available', { opponentMatches: match.opponentMatches })
        : tr('{opponentMatches} of {wantedMatches} matches. Add {missing} more: with fewer, what {opponent} does may only be chance.', { opponentMatches: match.opponentMatches, wantedMatches: match.wantedMatches, missing, opponent }),
  })

  const known = match.maps.length > 0
  const mapNames = match.maps.map(formatMapName).join(', ')
  steps.push({
    key: 'veto',
    title: tr('Maps and veto'),
    status: known ? 'done' : 'todo',
    detail: known
      ? tr('Playing {mapNames}', { mapNames })
      : tr('The map is not known yet. Follow the plan during the veto, then choose the map here to open its dossier.'),
  })

  const recorded = (map: string) => (match.mapPlans.find((plan) => plan.mapName === map)?.opponent.matches ?? 0) > 0
  const unseen = match.maps.filter((map) => !recorded(map))
  steps.push({
    key: 'dossier',
    title: tr('Opponent dossier'),
    status: !known ? 'later' : unseen.length > 0 ? 'todo' : 'done',
    detail: !known
      ? tr('Comes with the map. The dossiers of all their maps can be read before.')
      : unseen.length > 0
        ? tr('No demo of {opponent} on {list}: add one to know how they play it.', { opponent, list: unseen.map(formatMapName).join(', ') })
        : tr('Ready for {mapNames}', { mapNames }),
  })

  const sides = (['t', 'ct'] as const).filter((side) => !match.instructions.some((instruction) => instruction.side === side))
  steps.push({
    key: 'instructions',
    title: tr('Instructions'),
    status: sides.length === 0 ? 'done' : 'todo',
    detail:
      sides.length === 0
        ? trCount(match.instructions.length, '1 instruction shared with the team', '{count} instructions shared with the team')
        : tr('Nothing yet for the {list} side. Up to three per side: more would not be remembered.', { list: sides.map((side) => side.toUpperCase()).join(tr(' and ')) }),
  })

  const reviewed = match.instructions.length > 0 && match.instructions.every((instruction) => instruction.followed !== null)
  steps.push({
    key: 'debrief',
    title: tr('Debrief'),
    status: !started && match.played.length === 0 ? 'later' : match.played.length > 0 && reviewed ? 'done' : 'todo',
    detail:
      match.played.length === 0
        ? started
          ? tr('Add the demo of the match and give it the date of the match: it will show up here.')
          : tr('After the match, its demo is compared with the plan.')
        : reviewed
          ? tr('Match compared with the plan')
          : tr('The demo is in. Say which instructions were followed.'),
  })
  return steps
}

/** Why a map is banned or picked, from the results of both teams. */
export function describeMap(match: MatchPreparation, mapName: string): string {
  const plan = match.mapPlans.find((map) => map.mapName === mapName)
  if (!plan) {
    return ''
  }
  const tell = (record: { matches: number; wins: number }) => (record.matches === 0 ? tr('never played it') : tr('won {wins} of {matches}', { wins: record.wins, matches: record.matches }))
  return tr('You {own}, they {opponent}', { own: tell(plan.own), opponent: tell(plan.opponent) })
}
