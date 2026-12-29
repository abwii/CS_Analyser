import { useEffect, useState } from 'react'
import { FewMatches } from './FewMatches'
import { fetchPlayerHabits } from '../api/players'
import { habitReport } from '../lib/habitReport'
import type { PlayerHabits } from '../types'
import { HabitVerdictList } from './HabitVerdictList'
import { getLocale, tr } from '../lib/i18n'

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
          setError(err instanceof Error ? err.message : tr('failed to load habits'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [playerId])

  return (
    <section className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="block-title">{tr('Habits')}</h2>
        {habits && <p className="text-xs text-muted">{tr('Over the last {count} matches. Click a habit to watch its rounds.', { count: habits.matches.length })}</p>}
      </div>

      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}
      {!error && !habits && <p className="px-4 py-3 text-sm text-muted">{tr('Loading habits')}</p>}

      {!error && habits && (
        <div className="space-y-3 px-4 py-3">
          <FewMatches matches={habits.matches.length} />
          {habitReport(habits.overall, habits.matches).map((paragraph) => (
            <p key={paragraph} className="text-sm text-body">
              {paragraph}
            </p>
          ))}
          {habits.overall.length > 0 && <HabitVerdictList verdicts={habits.overall} rounds={habits.rounds} />}
          {habits.matches.length === 0 && <p className="text-sm text-muted">{tr('No match yet. Habits show from the first demo this player is in.')}</p>}
          {habits.matches.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMatches((current) => !current)}
              className="btn btn-sm"
            >
              {showMatches ? tr('Hide matches') : tr('Show by match')}
            </button>
          )}
          {showMatches && (
            <ul className="space-y-3">
              {habits.matches.map((match) => (
                <li key={match.demoId} className="space-y-1 border-t border-line pt-3">
                  <p className="text-xs text-muted">
                    {match.mapName || tr('Unknown map')}, {new Date(match.playedAt).toLocaleDateString(getLocale())}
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
