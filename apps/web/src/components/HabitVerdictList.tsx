import type { HabitVerdict } from '../types'

function formatValue(value: number, unit: string): string {
  if (unit === '%') {
    return `${value.toFixed(0)}%`
  }
  return `${unit === 'ADR' ? value.toFixed(0) : value.toFixed(2)} ${unit}`
}

function VerdictBadge({ verdict }: { verdict: HabitVerdict }) {
  const good = verdict.kind === 'good'
  return (
    <span
      title={`${good ? 'Good' : 'Bad'} habit threshold: ${formatValue(verdict.threshold, verdict.unit)}`}
      className={`inline-block rounded border px-2 py-1 text-xs ${
        good ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'
      }`}
    >
      {good ? '+' : '-'} {verdict.label} ({formatValue(verdict.value, verdict.unit)})
    </span>
  )
}

export function HabitVerdictList({ verdicts }: { verdicts: HabitVerdict[] }) {
  if (verdicts.length === 0) {
    return <span className="text-xs text-slate-400">Nothing stands out</span>
  }
  return (
    <div className="flex flex-wrap gap-2">
      {verdicts.map((verdict) => (
        <VerdictBadge key={verdict.rule} verdict={verdict} />
      ))}
    </div>
  )
}
