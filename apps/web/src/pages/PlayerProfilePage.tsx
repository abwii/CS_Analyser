import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { fetchPlayerProfile } from '../api/players'
import { FaceitRecentMatchesPanel } from '../components/FaceitRecentMatchesPanel'
import { FaceitStatsPanel } from '../components/FaceitStatsPanel'
import { HabitsPanel } from '../components/HabitsPanel'
import { MatchHistoryPanel } from '../components/MatchHistoryPanel'
import { MetricsDashboard } from '../components/MetricsDashboard'
import { PositionsPanel } from '../components/PositionsPanel'
import type { PlayerProfile } from '../types'

export function PlayerProfilePage() {
  const { playerId } = useParams<{ playerId: string }>()
  const [profile, setProfile] = useState<PlayerProfile | null>(null)
  const [error, setError] = useState<string | null>(null)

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
        </header>

        <MetricsDashboard metrics={profile.metrics} />

        <HabitsPanel playerId={profile.playerId} />

        <MatchHistoryPanel playerId={profile.playerId} />

        <PositionsPanel key={profile.playerId} playerId={profile.playerId} />

        <FaceitStatsPanel playerId={profile.playerId} />

        <FaceitRecentMatchesPanel playerId={profile.playerId} />
      </div>
    </div>
  )
}
