import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { fetchPlayerProfile } from '../api/players'
import { FaceitRecentMatchesPanel } from '../components/FaceitRecentMatchesPanel'
import { FaceitStatsPanel } from '../components/FaceitStatsPanel'
import { HabitsPanel } from '../components/HabitsPanel'
import { PlayerSearch } from '../components/PlayerSearch'
import { ProfileSharing } from '../components/ProfileSharing'
import { MatchHistoryPanel } from '../components/MatchHistoryPanel'
import { MetricsDashboard } from '../components/MetricsDashboard'
import { PositionsPanel } from '../components/PositionsPanel'
import { getSessionToken, getSteamId } from '../lib/auth'
import type { PlayerProfile } from '../types'

export function PlayerProfilePage() {
  const { playerId } = useParams<{ playerId: string }>()
  const [profile, setProfile] = useState<PlayerProfile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const own = playerId !== undefined && playerId === getSteamId()

  useEffect(() => {
    if (!playerId) {
      return
    }
    let cancelled = false

    fetchPlayerProfile(playerId)
      .then((data) => {
        if (!cancelled) {
          setProfile(data)
          setError(null)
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
    return (
      <div className="mx-auto max-w-4xl space-y-6 p-8">
        <p className="text-sm text-slate-600">
          {own ? (
            <>
              No demo you played in has been added yet. Your profile fills in from the first one.{' '}
              <Link to="/" className="underline">
                See the first steps
              </Link>
              .
            </>
          ) : (
            error
          )}
        </p>
        {own && <ProfileSharing />}
      </div>
    )
  }

  if (!profile) {
    return <div className="p-8 text-sm text-slate-400">Loading player profile</div>
  }

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold text-slate-900">{profile.playerName}</h1>
          {getSessionToken() && (
            <PlayerSearch
              placeholder="Compare with a player"
              onSelect={(otherId) => navigate(`/compare/${profile.playerId}/${otherId}`)}
            />
          )}
        </header>

        {own && <ProfileSharing />}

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
