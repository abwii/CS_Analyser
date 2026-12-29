import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchPlayerMatches } from '../api/players'
import type { MatchPerformance } from '../types'
import { formatMapName } from '../lib/rounds'
import { MetricsGuide } from './MetricsGuide'
import { getLocale, percent, tr } from '../lib/i18n'

const PAGE_SIZE = 10

interface MatchHistoryPanelProps {
  playerId: string
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(getLocale())
}

export function MatchHistoryPanel({ playerId }: MatchHistoryPanelProps) {
  const [matches, setMatches] = useState<MatchPerformance[] | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  useEffect(() => {
    setPage(1)
  }, [playerId])

  useEffect(() => {
    let cancelled = false

    fetchPlayerMatches(playerId, page, PAGE_SIZE)
      .then((data) => {
        if (!cancelled) {
          setMatches(data.matches)
          setTotal(data.total)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load match history'))
        }
      })

    return () => {
      cancelled = true
    }
  }, [playerId, page])

  return (
    <div className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="block-title">{tr('Match history')}</h2>
        <p className="text-xs text-muted">{tr('Per-match performance, most recent first - career averages above can hide recent form swings')}</p>
      </div>

      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}

      {!error && !matches && <p className="px-4 py-3 text-sm text-muted">{tr('Loading match history')}</p>}

      {!error && matches && matches.length === 0 && (
        <p className="px-4 py-3 text-sm text-muted">{tr('No match yet. They come from the demos this player is in.')}</p>
      )}

      {!error && matches && matches.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{tr('Date')}</th>
                <th className="px-4 py-2 font-medium">{tr('Map')}</th>
                <th className="px-4 py-2 font-medium">{tr('Score')}</th>
                <th className="px-4 py-2 font-medium">{tr('KPR')}</th>
                <th className="px-4 py-2 font-medium">{tr('DPR')}</th>
                <th className="px-4 py-2 font-medium">{tr('KAST')}</th>
                <th className="px-4 py-2 font-medium">{tr('Impact')}</th>
                <th className="px-4 py-2 font-medium">{tr('ADR')}</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((match) => (
                <tr key={match.demoId} className="border-b border-line last:border-0">
                  <td className="px-4 py-2 text-body">{formatDate(match.playedAt)}</td>
                  <td className="px-4 py-2 text-ink">
                    <Link to={`/demos/${match.demoId}`} className="underline">
                      {formatMapName(match.mapName) || tr('Unknown map')}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-body">
                    {match.teamTScore} - {match.teamCtScore}
                  </td>
                  <td className="px-4 py-2 text-body">{match.metrics.kpr.toFixed(2)}</td>
                  <td className="px-4 py-2 text-body">{match.metrics.dpr.toFixed(2)}</td>
                  <td className="px-4 py-2 text-body">{percent(match.metrics.kast)}</td>
                  <td className="px-4 py-2 text-body">{match.metrics.impact.toFixed(2)}</td>
                  <td className="px-4 py-2 text-body">{match.metrics.adr.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex items-center justify-between border-t border-line px-4 py-3">
            <span className="text-sm text-muted">
              {tr('Page {page} of {totalPages} ({total} matches)', { page, totalPages, total })}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
              >
                {tr('Previous')}
              </button>
              <button
                type="button"
                className="btn"
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
              >
                {tr('Next')}
              </button>
            </div>
          </div>
          <MetricsGuide />
        </div>
      )}
    </div>
  )
}
