import { useEffect, useState } from 'react'
import { fetchPlayerHabits } from '../api/players'
import type { PlayerHabits } from '../types'
import { HabitVerdictList } from './HabitVerdictList'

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
        {habits && <p className="text-xs text-slate-400">Over the last {habits.matches.length} matches. Click a habit to watch its rounds.</p>}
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
          {habits.overall.length > 0 && <HabitVerdictList verdicts={habits.overall} rounds={habits.rounds} />}
          {habits.matches.length === 0 && <p className="text-sm text-slate-500">No match yet. Habits show from the first demo this player is in.</p>}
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
                    {match.mapName || 'Unknown map'}, {new Date(match.playedAt).toLocaleDateString()}
                  </p>
                  <HabitVerdictList verdicts={match.verdicts} rounds={habits.rounds} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
