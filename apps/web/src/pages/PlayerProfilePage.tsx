import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PageError, PageLoading } from '../components/PageState'
import { fetchPlayerProfile } from '../api/players'
import { FaceitRecentMatchesPanel } from '../components/FaceitRecentMatchesPanel'
import { FaceitStatsPanel } from '../components/FaceitStatsPanel'
import { HabitsPanel } from '../components/HabitsPanel'
import { PlayerSearch } from '../components/PlayerSearch'
import { ProfileSharing } from '../components/ProfileSharing'
import { MatchHistoryPanel } from '../components/MatchHistoryPanel'
import { MyDataPanel } from '../components/MyDataPanel'
import { MetricsDashboard } from '../components/MetricsDashboard'
import { WeaponsPanel } from '../components/WeaponsPanel'
import { PositionsPanel } from '../components/PositionsPanel'
import { getSessionToken, getSteamId } from '../lib/auth'
import type { PlayerProfile } from '../types'
import { tr } from '../lib/i18n'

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
          setError(err instanceof Error ? err.message : tr('failed to load player profile'))
        }
      })

    return () => {
      cancelled = true
    }
  }, [playerId])

  if (!playerId) {
    return <PageError message={tr('Missing player id')} />
  }

  if (error) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 p-8">
        <p className="text-sm text-body">
          {own ? (
            <>
              {tr('No demo you played in has been added yet. Your profile fills in from the first one.')}{' '}
              <Link to="/" className="underline">
                {tr('See the first steps')}
              </Link>
              .
            </>
          ) : (
            error
          )}
        </p>
        {own && <ProfileSharing />}
        {own && <MyDataPanel />}
      </div>
    )
  }

  if (!profile) {
    return <PageLoading label={tr('Loading player profile')} />
  }

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1>{profile.playerName}</h1>
          {getSessionToken() && (
            <PlayerSearch
              placeholder={tr('Compare with a player')}
              onSelect={(otherId) => navigate(`/compare/${profile.playerId}/${otherId}`)}
            />
          )}
        </header>

        {own && <ProfileSharing />}

        <MetricsDashboard metrics={profile.metrics} />

        <HabitsPanel playerId={profile.playerId} />

        <WeaponsPanel key={`weapons-${profile.playerId}`} playerId={profile.playerId} />

        <MatchHistoryPanel playerId={profile.playerId} />

        <PositionsPanel key={profile.playerId} playerId={profile.playerId} />

        <FaceitStatsPanel playerId={profile.playerId} />

        <FaceitRecentMatchesPanel playerId={profile.playerId} />

        {own && <MyDataPanel />}
      </div>
    </div>
  )
}
