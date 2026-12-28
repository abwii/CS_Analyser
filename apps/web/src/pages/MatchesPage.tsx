import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createMatch, fetchMatches } from '../api/matches'
import { createTeam, fetchTeams } from '../api/teams'
import { MatchForm } from '../components/MatchForm'
import type { MatchFormValues } from '../components/MatchForm'
import { withAuth } from '../hoc/withAuth'
import { formatMapName } from '../lib/rounds'
import { canManage } from '../lib/teamRoles'
import type { PlannedMatch, Team } from '../types'

function MatchList({ title, matches }: { title: string; matches: PlannedMatch[] }) {
  if (matches.length === 0) {
    return null
  }
  return (
    <section className="rounded-lg border border-slate-200 bg-white text-sm">
      <h2 className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
      <ul className="divide-y divide-slate-100">
        {matches.map((match) => (
          <li key={match.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-slate-600">
            <Link to={`/teams/${match.teamId}/matches/${match.id}`} className="text-slate-900 underline">
              {match.teamName} vs {match.opponentName}
            </Link>
            <span>
              {match.format}
              {match.maps.length > 0 && `, ${match.maps.map(formatMapName).join(', ')}`}, {new Date(match.scheduledAt).toLocaleString()}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function MatchesPage() {
  const navigate = useNavigate()
  const [teams, setTeams] = useState<Team[]>([])
  const [matches, setMatches] = useState<PlannedMatch[] | null>(null)
  const [teamId, setTeamId] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchTeams(), fetchMatches()])
      .then(([allTeams, allMatches]) => {
        if (!cancelled) {
          setTeams(allTeams)
          setMatches(allMatches)
          setTeamId(allTeams.find((team) => !team.ownerTeamId && canManage(team.role))?.id ?? '')
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load matches')
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const managed = teams.filter((team) => !team.ownerTeamId && canManage(team.role))
  const now = new Date()
  const upcoming = matches?.filter((match) => new Date(match.scheduledAt) > now).reverse() ?? []
  const past = matches?.filter((match) => new Date(match.scheduledAt) <= now) ?? []

  async function handleCreate({ newOpponent, ...values }: MatchFormValues) {
    const opponentId = newOpponent ? (await createTeam({ name: newOpponent, members: [], ownerTeamId: teamId })).id : values.opponentId
    const { id } = await createMatch(teamId, { ...values, opponentId, maps: [] })
    navigate(`/teams/${teamId}/matches/${id}`)
  }

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <h1 className="text-xl font-semibold text-slate-900">Matches</h1>
          <p className="text-sm text-slate-500">Prepare each match step by step, from the opponent roster to the debrief.</p>
        </header>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {!error && !matches && <p className="text-sm text-slate-400">Loading matches</p>}

        {managed.length > 0 && (
          <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-medium text-slate-800">Prepare a match</h2>
            {managed.length > 1 && (
              <label className="block text-sm text-slate-600">
                Your team
                <select
                  value={teamId}
                  onChange={(event) => setTeamId(event.target.value)}
                  className="mt-1 block w-full rounded border border-slate-300 bg-white px-3 py-1.5"
                >
                  {managed.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <MatchForm
              key={teamId}
              opponents={teams.filter((team) => team.ownerTeamId === teamId)}
              submitLabel="Prepare this match"
              onSubmit={handleCreate}
            />
          </section>
        )}

        {matches && managed.length === 0 && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            Matches are created by the captain or the coach of a team.{' '}
            <Link to="/teams" className="underline">
              See your teams
            </Link>
            .
          </p>
        )}

        <MatchList title="Upcoming" matches={upcoming} />
        <MatchList title="Played" matches={past} />
      </div>
    </div>
  )
}

const ProtectedMatchesPage = withAuth(MatchesPage)

export default ProtectedMatchesPage
