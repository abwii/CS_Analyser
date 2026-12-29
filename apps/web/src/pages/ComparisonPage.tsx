import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { PageError, PageLoading } from '../components/PageState'
import { fetchPlayerProfile } from '../api/players'
import { RadarChart } from '../components/RadarChart'
import type { RadarPlayerData } from '../types'
import { tr } from '../lib/i18n'

export function ComparisonPage() {
  const { playerAId, playerBId } = useParams<{ playerAId: string; playerBId: string }>()
  const [playerA, setPlayerA] = useState<RadarPlayerData | null>(null)
  const [playerB, setPlayerB] = useState<RadarPlayerData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!playerAId || !playerBId) {
      return
    }
    let cancelled = false

    Promise.all([fetchPlayerProfile(playerAId), fetchPlayerProfile(playerBId)])
      .then(([profileA, profileB]) => {
        if (cancelled) {
          return
        }
        setPlayerA({ playerId: profileA.playerId, playerName: profileA.playerName, metrics: profileA.metrics })
        setPlayerB({ playerId: profileB.playerId, playerName: profileB.playerName, metrics: profileB.metrics })
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load comparison'))
        }
      })

    return () => {
      cancelled = true
    }
  }, [playerAId, playerBId])

  if (!playerAId || !playerBId) {
    return <PageError message={tr('Missing player ids')} />
  }

  if (error) {
    return <PageError message={error} />
  }

  if (!playerA || !playerB) {
    return <PageLoading label={tr('Loading comparison')} />
  }

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <header>
          <h1>
            {tr('{teamA} vs {teamB}', { teamA: playerA.playerName, teamB: playerB.playerName })}
          </h1>
        </header>
        <RadarChart playerA={playerA} playerB={playerB} />
      </div>
    </div>
  )
}
