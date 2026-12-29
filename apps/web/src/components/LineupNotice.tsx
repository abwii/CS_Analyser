import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchLineups } from '../api/teams'
import { MATCH_TYPE_LABELS } from '../lib/matchTypes'
import { formatMapName } from '../lib/rounds'
import type { Lineup } from '../types'
import { getLocale, tr, trCount } from '../lib/i18n'

/** From this many absent players, a match says little about the current team. */
const TOO_MANY_MISSING = 2

function describeLineup({ missing, others }: Lineup): string {
  const names = others.length > 0 ? tr('with {list}', { list: others.join(', ') }) : ''
  if (missing === 0) {
    return names ? tr('Not in the roster: {list}', { list: others.join(', ') }) : tr('Current players')
  }
  return [tr('{missing} missing', { missing }), names].filter(Boolean).join(', ')
}

/** The matches the numbers of a page come from, with a warning for those played by other people. */
export function LineupNotice({ teamId, query, mapName }: { teamId: string; query: string; mapName?: string }) {
  const [lineups, setLineups] = useState<Lineup[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchLineups(teamId, query, mapName).then(
      (data) => {
        if (!cancelled) {
          setLineups(data)
          setError(null)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the matches')),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, query, mapName])

  if (error) {
    return <p className="text-sm text-bad">{error}</p>
  }
  if (!lineups || lineups.length === 0) {
    return null
  }
  const others = lineups.filter((lineup) => lineup.missing >= TOO_MANY_MISSING)

  return (
    <details className={`rounded-lg border text-sm print:hidden ${others.length > 0 ? 'border-warn-line bg-warn-soft text-warn' : 'border-line bg-surface text-body'}`}>
      <summary className="cursor-pointer px-4 py-3">
        {others.length > 0 ? (
          <>
            {trCount(others.length, '1 of these {matches} matches was played with 2 or more of the current players missing. Read the numbers with care, or keep the last matches only.', '{count} of these {matches} matches were played with 2 or more of the current players missing. Read the numbers with care, or keep the last matches only.', { matches: lineups.length })}
          </>
        ) : (
          <>
            {trCount(lineups.length, 'From 1 match, see which', 'From {count} matches, see which')}
          </>
        )}
      </summary>
      <ul className="divide-y divide-line border-t border-line bg-surface text-body">
        {lineups.map((lineup) => (
          <li key={lineup.demoId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2">
            <Link to={`/demos/${lineup.demoId}`} className="text-ink underline">
              {formatMapName(lineup.mapName)}, {new Date(lineup.playedAt).toLocaleDateString(getLocale())}
            </Link>
            <span className="text-xs text-muted">{MATCH_TYPE_LABELS[lineup.matchType]}</span>
            <span className={`ml-auto text-xs ${lineup.missing >= TOO_MANY_MISSING ? 'font-medium text-warn' : 'text-muted'}`}>
              {describeLineup(lineup)}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
