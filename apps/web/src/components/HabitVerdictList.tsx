import { useState } from 'react'
import { formatRounds } from '../lib/rounds'
import { HABIT_HELP } from '../lib/statHelp'
import type { HabitVerdict, RoundReference } from '../types'
import { RoundsDialog } from './RoundsDialog'
import { percent, tr, trServer } from '../lib/i18n'

function formatValue(value: number, unit: string): string {
  if (unit === '%') {
    return percent(value)
  }
  if (unit.startsWith('$')) {
    return `$${value.toFixed(0)}${unit.slice(1)}`
  }
  return `${unit === 'ADR' ? value.toFixed(0) : value.toFixed(2)} ${unit}`
}

function VerdictBadge({ verdict, onShow }: { verdict: HabitVerdict; onShow: () => void }) {
  const good = verdict.kind === 'good'
  const className = `inline-block rounded border px-2 py-1 text-left text-xs ${verdict.approximate ? 'border-dashed' : ''} ${
    good ? 'border-good-line bg-good-soft text-good' : 'border-bad-line bg-bad-soft text-bad'
  }`
  const title = verdict.approximate ? `${tr('Approximate: too few cases to be sure.')} ${HABIT_HELP[verdict.rule]}` : HABIT_HELP[verdict.rule]
  const text = `${good ? '+' : '-'} ${trServer(verdict.label)} (${verdict.approximate ? '≈ ' : ''}${formatValue(verdict.value, trServer(verdict.unit))})`
  if (verdict.rounds.length === 0) {
    return (
      <span title={title} className={className}>
        {text}
      </span>
    )
  }
  return (
    <button type="button" title={tr('{title} Watch {rounds}', { title, rounds: formatRounds(verdict.rounds.length) })} onClick={onShow} className={className}>
      <span className="underline decoration-dotted underline-offset-2">{text}</span>
    </button>
  )
}

interface HabitVerdictListProps {
  verdicts: HabitVerdict[]
  /** Rounds the verdicts refer to by position. */
  rounds: RoundReference[]
}

export function HabitVerdictList({ verdicts, rounds }: HabitVerdictListProps) {
  const [shown, setShown] = useState<HabitVerdict | null>(null)
  if (verdicts.length === 0) {
    return <span className="text-xs text-muted">{tr('Nothing stands out')}</span>
  }
  return (
    <div className="flex flex-wrap gap-2">
      {verdicts.map((verdict) => (
        <VerdictBadge key={verdict.rule} verdict={verdict} onShow={() => setShown(verdict)} />
      ))}
      {shown && (
        <RoundsDialog
          title={trServer(shown.label)}
          note={[HABIT_HELP[shown.rule]]}
          rounds={shown.rounds.map((position) => rounds[position])}
          onClose={() => setShown(null)}
        />
      )}
    </div>
  )
}
