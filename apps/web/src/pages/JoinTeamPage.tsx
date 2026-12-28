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
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-xl space-y-4 rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">
        <h1 className="text-xl font-semibold text-slate-900">Join a team</h1>
        <p>
          You were invited to a team space. Its members will see your nickname and your stats from the demos of the team, and you
          will see its demos and opponents.
        </p>
        {error && <p className="text-red-600">{error}</p>}
        {getSteamId() ? (
          <button
            type="button"
            onClick={handleJoin}
            disabled={joining}
            className="rounded bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-40"
          >
            Join the team
          </button>
        ) : (
          <a
            href={steamLoginUrl()}
            onClick={() => rememberReturnPath(`/join/${token}`)}
            className="inline-block rounded bg-slate-900 px-4 py-2 font-medium text-white"
          >
            Sign in with Steam to join
          </a>
        )}
      </div>
    </div>
  )
}
