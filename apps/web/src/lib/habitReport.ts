import type { HabitMatch, HabitRule, HabitVerdict } from '../types'
import { percent, tr, trCount, trServer } from './i18n'

type Words = Partial<Record<HabitVerdict['kind'], string>>

/** A coaching remark for each verdict. {value} is what was measured. */
function remark(rule: HabitRule, value: string): Words {
  const values = { value }
  const remarks: Record<HabitRule, Words> = {
    kast: {
      good: tr('They contribute in {value} of rounds (kill, assist, survival or traded death).', values),
      bad: tr('They only contribute in {value} of rounds (kill, assist, survival or traded death).', values),
    },
    damage: {
      good: tr('They deal a lot of damage: {value} per round.', values),
      bad: tr('They deal little damage: {value} per round.', values),
    },
    survival: {
      good: tr('They are hard to kill, at {value} deaths per round.', values),
      bad: tr('They give away too many lives, at {value} deaths per round.', values),
    },
    trades: {
      good: tr('Teammates are close when they fall: {value} of their deaths are traded.', values),
      bad: tr('They often die alone: only {value} of their deaths are traded.', values),
    },
    openings: {
      good: tr('They win {value} of the opening duels they take.', values),
      bad: tr('They win only {value} of the opening duels they take.', values),
    },
    setups: {
      good: tr('Their CT position is hard to read: the most frequent area covers {value} of rounds.', values),
      bad: tr('Their CT position is predictable: they hold the same area in {value} of rounds.', values),
    },
    flashes: {
      good: tr('Their flashes reach the enemy, with {value} enemies blinded per flash.', values),
      bad: tr('Their flashes blind few enemies, with only {value} per flash.', values),
    },
    flash_kills: {
      good: tr('A blind enemy is killed after {value} of their flashes.', values),
      bad: tr('The team rarely gains from their flashes: a blind enemy is killed after only {value} of them.', values),
    },
    team_flashes: {
      good: tr('Their flashes spare their own team, with {value} teammates blinded per flash.', values),
      bad: tr('They blind their own team, with {value} teammates blinded per flash.', values),
    },
    utility_damage: {
      good: tr('Their grenades hurt, with {value} damage per round from HE and molotovs.', values),
      bad: tr('Their grenades do little, with {value} damage per round from HE and molotovs.', values),
    },
    unused_utility: {
      good: tr('They use what they buy: {value} of grenades left when they die.', values),
      bad: tr('They die with their grenades: {value} left on average.', values),
    },
    buys: {
      bad: tr('They do not buy like the rest of the team in {value} of full buys and ecos.', values),
    },
    stopping: {
      good: tr('They stop before shooting: the first bullet leaves standing still in {value} of their rifle bursts.', values),
      bad: tr('They shoot while moving: the first bullet leaves standing still in only {value} of their rifle bursts.', values),
    },
  }
  return remarks[rule]
}

function measured({ rule, value }: HabitVerdict): string {
  switch (rule) {
    case 'damage':
      return value.toFixed(0)
    case 'survival':
    case 'flashes':
    case 'team_flashes':
      return value.toFixed(2)
    case 'utility_damage':
      return value.toFixed(1)
    case 'unused_utility':
      return `$${value.toFixed(0)}`
    default:
      return percent(value)
  }
}

function describe(verdicts: HabitVerdict[], kind: HabitVerdict['kind']): string {
  return verdicts
    .filter((verdict) => verdict.kind === kind && !verdict.approximate)
    .map((verdict) => remark(verdict.rule, measured(verdict))[kind])
    .join(' ')
}

/** Under this number of matches, two bad games in a row would pass for a habit. */
const RECURRING_MATCHES = 3

/** The bad verdicts seen in at least half of the matches. */
function recurring(matches: HabitMatch[]): string {
  if (matches.length < RECURRING_MATCHES) {
    return ''
  }
  const counts = new Map<string, number>()
  for (const verdict of matches.flatMap((match) => match.verdicts)) {
    if (verdict.kind === 'bad') {
      counts.set(verdict.label, (counts.get(verdict.label) ?? 0) + 1)
    }
  }
  return [...counts]
    .filter(([, count]) => count * 2 >= matches.length)
    .map(([label, count]) => {
      const name = trServer(label)
      return tr('{habit} ({count} of {of} matches)', { habit: name.charAt(0).toLowerCase() + name.slice(1), count, of: matches.length })
    })
    .join(', ')
}

/** The verdicts in short paragraphs: strengths, weaknesses, then the weaknesses that come back match after match. */
export function habitReport(overall: HabitVerdict[], matches: HabitMatch[]): string[] {
  if (matches.length === 0) {
    return []
  }
  const period = trCount(matches.length, 'In the only match on record.', 'Over the last {count} matches.')
  const good = describe(overall, 'good')
  const bad = describe(overall, 'bad')
  const doubt = overall.some((verdict) => verdict.approximate) ? tr('What is marked ≈ comes from too few cases to be sure.') : ''
  if (!good && !bad && doubt) {
    return [`${period} ${doubt}`]
  }
  if (!good && !bad) {
    return [`${period} ${tr('No habit stands out: every number is in the average range or was measured on too few rounds.')}`]
  }
  const paragraphs: string[] = [good && `${tr('Strengths:')} ${good}`, bad && `${tr('To work on:')} ${bad}`].filter(Boolean)
  paragraphs[0] = `${period} ${paragraphs[0]}`
  const again = recurring(matches)
  return [...paragraphs, again && tr('Keeps coming back: {habits}.', { habits: again }), doubt].filter(Boolean)
}
