import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { fetchPlayerProfile } from '../api/players'
import { FaceitRecentMatchesPanel } from '../components/FaceitRecentMatchesPanel'
import { FaceitStatsPanel } from '../components/FaceitStatsPanel'
import { HabitsPanel } from '../components/HabitsPanel'
import { MapCanvas } from '../components/MapCanvas'
import { MatchHistoryPanel } from '../components/MatchHistoryPanel'
import { MetricsDashboard } from '../components/MetricsDashboard'
import { HEATMAP_COLOR_STEPS } from '../lib/heatmap'
import type { PlayerProfile } from '../types'

export function PlayerProfilePage() {
  const { playerId } = useParams<{ playerId: string }>()
  const [profile, setProfile] = useState<PlayerProfile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [heatmap, setHeatmap] = useState(false)

  useEffect(() => {
    if (!playerId) {
      return
    }
    let cancelled = false

    fetchPlayerProfile(playerId)
      .then((data) => {
        if (!cancelled) {
          setProfile(data)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load player profile')
        }
      })

    return () => {
      cancelled = true
    }
  }, [playerId])

  if (!playerId) {
    return <div className="p-8 text-sm text-red-600">Missing player id</div>
  }

  if (error) {
    return <div className="p-8 text-sm text-red-600">{error}</div>
  }

  if (!profile) {
    return <div className="p-8 text-sm text-slate-400">Loading player profile</div>
  }

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <h1 className="text-xl font-semibold text-slate-900">{profile.playerName}</h1>
          <p className="text-sm text-slate-500">{profile.map.name || 'Unknown map'}</p>
        </header>

        <MetricsDashboard metrics={profile.metrics} />

        <HabitsPanel playerId={profile.playerId} />

        <MatchHistoryPanel playerId={profile.playerId} />

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Position samples</h2>
            <button
              type="button"
              onClick={() => setHeatmap((current) => !current)}
              className="rounded border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50"
            >
              {heatmap ? 'Show points' : 'Show heatmap'}
            </button>
          </div>

          <MapCanvas
            mapImageUrl={profile.map.imageUrl || '/placeholder-map.svg'}
            bounds={profile.map.bounds}
            points={profile.positions}
            heatmap={heatmap}
          />

          {heatmap && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Less</span>
              <span
                className="h-2 w-32 rounded-full"
                style={{ background: `linear-gradient(to right, ${HEATMAP_COLOR_STEPS.join(', ')})` }}
              />
              <span>More</span>
            </div>
          )}
        </div>

        <FaceitStatsPanel playerId={profile.playerId} />

        <FaceitRecentMatchesPanel playerId={profile.playerId} />
      </div>
    </div>
  )
}
