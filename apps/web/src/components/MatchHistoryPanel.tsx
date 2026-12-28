import { useEffect, useState } from 'react'
import { fetchPlayerMatches } from '../api/players'
import type { MatchPerformance } from '../types'
import { MetricsGuide } from './MetricsGuide'

const PAGE_SIZE = 10

interface MatchHistoryPanelProps {
  playerId: string
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString()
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
          setError(err instanceof Error ? err.message : 'failed to load match history')
        }
      })

    return () => {
      cancelled = true
    }
  }, [playerId, page])

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Match history</h2>
        <p className="text-xs text-slate-400">Per-match performance, most recent first - career averages above can hide recent form swings</p>
      </div>

      {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}

      {!error && !matches && <p className="px-4 py-3 text-sm text-slate-400">Loading match history</p>}

      {!error && matches && matches.length === 0 && (
        <p className="px-4 py-3 text-sm text-slate-500">No match yet. They come from the demos this player is in.</p>
      )}

      {!error && matches && matches.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-4 py-2 font-medium">Map</th>
                <th className="px-4 py-2 font-medium">Score</th>
                <th className="px-4 py-2 font-medium">KPR</th>
                <th className="px-4 py-2 font-medium">DPR</th>
                <th className="px-4 py-2 font-medium">KAST</th>
                <th className="px-4 py-2 font-medium">Impact</th>
                <th className="px-4 py-2 font-medium">ADR</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((match) => (
                <tr key={match.demoId} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2 text-slate-600">{formatDate(match.playedAt)}</td>
                  <td className="px-4 py-2 text-slate-800">{match.mapName || 'Unknown map'}</td>
                  <td className="px-4 py-2 text-slate-600">
                    {match.teamTScore} - {match.teamCtScore}
                  </td>
                  <td className="px-4 py-2 text-slate-600">{match.metrics.kpr.toFixed(2)}</td>
                  <td className="px-4 py-2 text-slate-600">{match.metrics.dpr.toFixed(2)}</td>
                  <td className="px-4 py-2 text-slate-600">{match.metrics.kast.toFixed(0)}%</td>
                  <td className="px-4 py-2 text-slate-600">{match.metrics.impact.toFixed(2)}</td>
                  <td className="px-4 py-2 text-slate-600">{match.metrics.adr.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
            <span className="text-sm text-slate-500">
              Page {page} of {totalPages} ({total} matches)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700 disabled:opacity-40"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700 disabled:opacity-40"
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          </div>
          <MetricsGuide />
        </div>
      )}
    </div>
  )
}
