import { useEffect, useState } from 'react'
import { fetchPlayerHabits } from '../api/players'
import type { HabitVerdict, PlayerHabits } from '../types'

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

function VerdictList({ verdicts }: { verdicts: HabitVerdict[] }) {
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

export function HabitsPanel({ playerId }: { playerId: string }) {
  const [habits, setHabits] = useState<PlayerHabits | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showMatches, setShowMatches] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchPlayerHabits(playerId)
      .then((data) => {
        if (!cancelled) {
          setHabits(data)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load habits')
        }
      })
    return () => {
      cancelled = true
    }
  }, [playerId])

  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Habits</h2>
        {habits && <p className="text-xs text-slate-400">Over the last {habits.matches.length} matches</p>}
      </div>

      {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}
      {!error && !habits && <p className="px-4 py-3 text-sm text-slate-400">Loading habits</p>}

      {!error && habits && (
        <div className="space-y-3 px-4 py-3">
          {habits.report.map((paragraph) => (
            <p key={paragraph} className="text-sm text-slate-700">
              {paragraph}
            </p>
          ))}
          {habits.overall.length > 0 && <VerdictList verdicts={habits.overall} />}
          {habits.matches.length === 0 && <p className="text-sm text-slate-400">No match on record</p>}
          {habits.matches.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMatches((current) => !current)}
              className="rounded border border-slate-300 px-3 py-1 text-xs text-slate-700"
            >
              {showMatches ? 'Hide matches' : 'Show by match'}
            </button>
          )}
          {showMatches && (
            <ul className="space-y-3">
              {habits.matches.map((match) => (
                <li key={match.demoId} className="space-y-1 border-t border-slate-100 pt-3">
                  <p className="text-xs text-slate-500">
                    {match.mapName || 'Unknown map'}, {new Date(match.createdAt).toLocaleDateString()}
                  </p>
                  <VerdictList verdicts={match.verdicts} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
