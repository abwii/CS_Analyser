import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createMatch, fetchMatches } from '../api/matches'
import { fetchSeasons } from '../api/seasons'
import { createTeam, fetchTeams } from '../api/teams'
import { MatchForm } from '../components/MatchForm'
import type { MatchFormValues } from '../components/MatchForm'
import { withAuth } from '../hoc/withAuth'
import { formatMapName } from '../lib/rounds'
import { canManage } from '../lib/teamRoles'
import type { PlannedMatch, Season, Team } from '../types'
import { getLocale, tr } from '../lib/i18n'

function MatchList({ title, matches }: { title: string; matches: PlannedMatch[] }) {
  if (matches.length === 0) {
    return null
  }
  return (
    <section className="card text-sm">
      <h2 className="border-b border-line px-4 py-3 block-title">{title}</h2>
      <ul className="divide-y divide-line">
        {matches.map((match) => (
          <li key={match.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-body">
            <Link to={`/teams/${match.teamId}/matches/${match.id}`} className="text-ink underline">
              {tr('{teamName} vs {opponentName}', { teamName: match.teamName, opponentName: match.opponentName })}
            </Link>
            <span>
              {match.format}
              {match.maps.length > 0 && `, ${match.maps.map(formatMapName).join(', ')}`}, {new Date(match.scheduledAt).toLocaleString(getLocale())}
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
  const [seasons, setSeasons] = useState<Season[]>([])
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
          setError(err instanceof Error ? err.message : tr('failed to load matches'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    setSeasons([])
    if (!teamId) {
      return
    }
    let cancelled = false
    fetchSeasons(teamId).then(
      (data) => !cancelled && setSeasons(data),
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the seasons')),
    )
    return () => {
      cancelled = true
    }
  }, [teamId])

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
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header>
          <h1>{tr('Matches')}</h1>
          <p className="text-sm text-muted">{tr('Prepare each match step by step, from the opponent roster to the debrief.')}</p>
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}
        {!error && !matches && <p className="text-sm text-muted">{tr('Loading matches')}</p>}

        {managed.length > 0 && (
          <section className="space-y-3 card p-4">
            <h2 className="text-sm font-medium text-ink">{tr('Prepare a match')}</h2>
            {managed.length > 1 && (
              <label className="block text-sm text-body">
                {tr('Your team')}
                <select
                  value={teamId}
                  onChange={(event) => setTeamId(event.target.value)}
                  className="mt-1 block w-full field"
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
              seasons={seasons}
              submitLabel={tr('Prepare this match')}
              onSubmit={handleCreate}
            />
          </section>
        )}

        {matches && managed.length === 0 && (
          <p className="card p-4 text-sm text-body">
            {tr('Matches are created by the captain or the coach of a team.')}{' '}
            <Link to="/teams" className="underline">
              {tr('See your teams')}
            </Link>
            .
          </p>
        )}

        <MatchList title={tr('Upcoming')} matches={upcoming} />
        <MatchList title={tr('Played')} matches={past} />
      </div>
    </div>
  )
}

const ProtectedMatchesPage = withAuth(MatchesPage)

export default ProtectedMatchesPage
