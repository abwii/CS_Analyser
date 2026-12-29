import { useEffect, useState } from 'react'
import { fetchFaceitStats } from '../api/players'
import type { FaceitStats } from '../types'
import { percent, tr } from '../lib/i18n'

interface FaceitStatsPanelProps {
  playerId: string
}

export function FaceitStatsPanel({ playerId }: FaceitStatsPanelProps) {
  const [stats, setStats] = useState<FaceitStats | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    fetchFaceitStats(playerId)
      .then((data) => {
        if (!cancelled) {
          setStats(data)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load faceit stats'))
        }
      })

    return () => {
      cancelled = true
    }
  }, [playerId])

  return (
    <div className="card">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="block-title">{tr('Faceit by map')}</h2>
        {stats?.available && stats.faceitNickname && (
          <span className="text-sm text-muted">{stats.faceitNickname}</span>
        )}
      </div>

      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}

      {!error && !stats && <p className="px-4 py-3 text-sm text-muted">{tr('Loading faceit stats')}</p>}

      {!error && stats && !stats.available && (
        <p className="px-4 py-3 text-sm text-muted">{tr('No linked faceit account found for this player')}</p>
      )}

      {!error && stats?.available && stats.byMap.length === 0 && (
        <p className="px-4 py-3 text-sm text-muted">{tr('No recent matches with a known map')}</p>
      )}

      {!error && stats?.available && stats.byMap.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{tr('Map')}</th>
                <th className="px-4 py-2 font-medium">{tr('Matches')}</th>
                <th className="px-4 py-2 font-medium">{tr('Win rate')}</th>
                <th className="px-4 py-2 font-medium">{tr('Avg K')}</th>
                <th className="px-4 py-2 font-medium">{tr('Avg D')}</th>
              </tr>
            </thead>
            <tbody>
              {stats.byMap.map((mapStats) => (
                <tr key={mapStats.map} className="border-b border-line last:border-0">
                  <td className="px-4 py-2 text-ink">{mapStats.map}</td>
                  <td className="px-4 py-2 text-body">{mapStats.matchesPlayed}</td>
                  <td className="px-4 py-2 text-body">{percent(mapStats.winRate)}</td>
                  <td className="px-4 py-2 text-body">{mapStats.avgKills.toFixed(1)}</td>
                  <td className="px-4 py-2 text-body">{mapStats.avgDeaths.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
