import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { steamLoginUrl } from '../api/auth'
import { joinTeam } from '../api/teams'
import { getSteamId } from '../lib/auth'
import { rememberReturnPath } from '../lib/returnPath'

export function JoinTeamPage() {
  const { token = '' } = useParams<{ token: string }>()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)

  function handleJoin() {
    setJoining(true)
    joinTeam(token)
      .then((team) => navigate(`/teams/${team.id}`, { replace: true }))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'failed to join the team')
        setJoining(false)
      })
  }

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-xl space-y-4 card p-6 text-sm text-body">
        <h1>Join a team</h1>
        <p>
          You were invited to a team space. Its members will see your nickname and your stats from the demos of the team, and you
          will see its demos and opponents.
        </p>
        {error && <p className="text-bad">{error}</p>}
        {getSteamId() ? (
          <button
            type="button"
            onClick={handleJoin}
            disabled={joining}
            className="btn btn-primary"
          >
            Join the team
          </button>
        ) : (
          <a
            href={steamLoginUrl()}
            onClick={() => rememberReturnPath(`/join/${token}`)}
            className="inline-block btn btn-primary"
          >
            Sign in with Steam to join
          </a>
        )}
      </div>
    </div>
  )
}
