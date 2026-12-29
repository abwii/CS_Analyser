import type { PlannedPractice, PracticeGoal, PracticePart, PracticeStrat, PresenceAnswer, Strat, TeamResults } from '../types'
import { formatMapName } from './rounds'
import { MEASURES, percentOf } from './teamwork'
import { OUR_STRATS } from './training'
import type { SessionBlock } from './training'
import { percent, tr } from './i18n'

export const ANSWERS: { value: PresenceAnswer; label: string }[] = [
  { value: 'yes', label: tr('I come') },
  { value: 'maybe', label: tr('Maybe') },
  { value: 'no', label: tr('I cannot') },
]

const MAX_STRATS = 3
const STRAT_MINUTES = 10
/** Same limits as the API. */
const MAX_TITLE = 100
const MAX_DETAIL = 1000
/** Under this, a share says nothing. */
const MIN_SAMPLE = 5

export function practiceName({ opponent }: Pick<PlannedPractice, 'opponent'>): string {
  return opponent ? tr('Practice vs {opponent}', { opponent }) : tr('Practice')
}

export function practicePlace({ mapName }: Pick<PlannedPractice, 'mapName'>): string {
  return mapName ? formatMapName(mapName) : tr('Any map')
}

export function stratPart(strat: Pick<Strat, 'id' | 'name'>, why: string): PracticePart {
  return { title: strat.name.slice(0, MAX_TITLE), detail: why, minutes: STRAT_MINUTES, stratId: strat.id }
}

/** Strats of a map worth repeating: those that lose most, then those never seen. */
export function stratsToReview(book: Strat[], results: TeamResults[], mapName: string): PracticePart[] {
  const onMap = book
    .filter((strat) => strat.mapName === mapName)
    .map((strat) => {
      const result = results.find((candidate) => candidate.stratId === strat.id)
      const played = result?.won.of ?? 0
      const won = result?.won.rounds.length ?? 0
      return { strat, played, lead: won - (played - won), why: played === 0 ? tr('Not played in the latest matches.') : tr('Won {won} of {played} in the latest matches.', { won, played }) }
    })
  const losing = onMap.filter(({ lead }) => lead < 0).sort((a, b) => a.lead - b.lead)
  const unseen = onMap.filter(({ played }) => played === 0)
  return [...losing, ...unseen].slice(0, MAX_STRATS).map(({ strat, why }) => stratPart(strat, why))
}

/** The proposed session, with the strats of the map in place of the general advice. */
export function planProgram(blocks: SessionBlock[], strats: PracticePart[]): PracticePart[] {
  const kept = strats.length > 0 ? blocks.filter((block) => block.title !== OUR_STRATS) : blocks
  const parts = kept.map(({ title, minutes, why, steps }) => ({
    title: title.slice(0, MAX_TITLE),
    minutes,
    detail: [why, ...steps.map((step) => step.text)].join('\n').slice(0, MAX_DETAIL),
    stratId: '',
  }))
  return [...parts, ...strats]
}

export interface GoalReview {
  tone: 'good' | 'bad' | 'neutral'
  title: string
  text: string
}

/** Whether the measure of the goal moved. A few rounds never prove much, and the sentence says so. */
export function reviewGoal({ now, before, matches }: PracticeGoal): GoalReview {
  const { label } = MEASURES[now.id]
  const text = [
    tr('{label}: {result} in this practice', { label, result: tr('{count} of {of}', { count: now.count, of: now.of }) + (now.of >= MIN_SAMPLE ? ` (${percent(percentOf(now))})` : '') }),
    before.of >= MIN_SAMPLE ? tr(', {before}% over the {matches} matches before.', { before: percentOf(before), matches }) : tr('. The matches before say too little to compare.'),
  ].join('')
  if (now.of < MIN_SAMPLE) {
    return { tone: 'neutral', title: tr('It came up too rarely to tell'), text }
  }
  if (before.of < MIN_SAMPLE) {
    return { tone: 'neutral', title: tr('A first measure'), text }
  }
  const change = percentOf(now) - percentOf(before)
  // Ten points over a scrim are within luck.
  if (Math.abs(change) < 10) {
    return { tone: 'neutral', title: tr('About the same as before'), text }
  }
  return change > 0 ? { tone: 'good', title: tr('Better than before'), text } : { tone: 'bad', title: tr('Not there yet'), text }
}

export function reviewStrats(strats: PracticeStrat[]): string {
  const planned = strats.filter((strat) => strat.planned)
  if (planned.length === 0) {
    return tr('No strat was planned.')
  }
  const played = planned.filter((strat) => strat.rounds.length > 0).length
  if (played === 0) {
    return tr('None of the planned strats was seen.')
  }
  return played === planned.length ? tr('Every planned strat was played.') : tr('{played} of the {count} planned strats played.', { played, count: planned.length })
}
