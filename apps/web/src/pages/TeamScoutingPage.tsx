import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageError, PageLoading } from '../components/PageState'
import { fetchPlayerHabits } from '../api/players'
import { fetchTeams, fetchTeamScouting } from '../api/teams'
import { HabitVerdictList } from '../components/HabitVerdictList'
import { ChangesPanel } from '../components/ChangesPanel'
import { LineupNotice } from '../components/LineupNotice'
import { MapPhoto } from '../components/MapPhoto'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { withAuth } from '../hoc/withAuth'
import { quizPath } from '../lib/quiz'
import { useMatchFilter } from '../lib/matchFilter'
import { formatMapName } from '../lib/rounds'
import type { PlayerHabits, MapScouting, Team, TeamScouting } from '../types'
import { approximately, percent, tr } from '../lib/i18n'

const KEY_PLAYERS = 5

const TENDENCY_LABELS: Record<MapScouting['tendency'], string> = {
  preferred: tr('Often played'),
  avoided: tr('Avoided, likely ban'),
  neutral: '',
  unknown: '',
}

const TENDENCY_STYLES: Record<MapScouting['tendency'], string> = {
  preferred: 'bg-bad-soft text-bad',
  avoided: 'bg-good-soft text-good',
  neutral: '',
  unknown: '',
}

function formatWins(map: MapScouting | undefined): string {
  if (!map || map.matches === 0) {
    return tr('Never played')
  }
  return tr('{wins} of {matches} won', { wins: map.wins, matches: map.matches })
}

function TeamScoutingPage() {
  const { teamId } = useParams<{ teamId: string }>()
  const [scouting, setScouting] = useState<TeamScouting | null>(null)
  const { types, setTypes, query, anyDateQuery } = useMatchFilter()
  const [habits, setHabits] = useState<Record<string, PlayerHabits>>({})
  const [teams, setTeams] = useState<Team[]>([])
  const [ownTeamId, setOwnTeamId] = useState('')
  const [ownScouting, setOwnScouting] = useState<TeamScouting | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!teamId) {
      return
    }
    let cancelled = false
    const fail = (err: unknown) => {
      if (!cancelled) {
        setError(err instanceof Error ? err.message : tr('failed to load scouting'))
      }
    }

    fetchTeams()
      .then((data) => {
        if (!cancelled) {
          setTeams(data.filter((team) => team.id !== teamId && !team.ownerTeamId && team.role !== 'visitor'))
          // An opponent is prepared by the team that follows it.
          setOwnTeamId(data.find((team) => team.id === teamId)?.ownerTeamId ?? '')
        }
      })
      .catch(fail)

    fetchTeamScouting(teamId, query)
      .then(async (data) => {
        if (cancelled) {
          return
        }
        setScouting(data)
        setError(null)
        const players = data.players.slice(0, KEY_PLAYERS)
        const results = await Promise.all(players.map((player) => fetchPlayerHabits(player.playerId)))
        if (!cancelled) {
          setHabits(Object.fromEntries(players.map((player, index) => [player.playerId, results[index]])))
        }
      })
      .catch(fail)

    return () => {
      cancelled = true
    }
  }, [teamId, query])

  useEffect(() => {
    setOwnScouting(null)
    if (!ownTeamId) {
      return
    }
    let cancelled = false
    fetchTeamScouting(ownTeamId, query)
      .then((data) => {
        if (!cancelled) {
          setOwnScouting(data)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load your team'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [ownTeamId, query])

  if (error) {
    return <PageError message={error} />
  }
  if (!scouting) {
    return <PageLoading label={tr('Loading scouting')} />
  }

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1>{tr('Preparing for {name}', { name: scouting.name })}</h1>
            <MatchTypeFilter value={types} onChange={setTypes} />
          </div>
          <p className="text-sm text-muted">
            {tr('Based on {matches} matches on the active map pool.', { matches: scouting.matches })}
          </p>
        </header>

        <LineupNotice teamId={scouting.id} query={query} />

        {!scouting.reliable && (
          <p className="rounded-lg border border-warn-line bg-warn-soft p-4 text-sm text-warn">
            {tr('Too few matches to call tendencies. Upload more demos of this team from the')}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>
            .
          </p>
        )}

        <section className="overflow-x-auto card">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <h2 className="block-title">{tr('Maps')}</h2>
              <p className="text-xs text-muted">
                {tr('Demos do not record vetoes: picks are estimated from how often each map was played and won. Open a map for its dossier, or its openings to see what they do step by step.')}
              </p>
            </div>
            <label className="text-sm text-body">
              {tr('Your team')}
              <select
                value={ownTeamId}
                onChange={(event) => setOwnTeamId(event.target.value)}
                className="ml-2 field"
              >
                <option value="">{tr('None')}</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">{tr('Map')}</th>
                <th className="px-4 py-2 font-medium">{tr('Pick estimate')}</th>
                <th className="px-4 py-2 font-medium">{scouting.name}</th>
                {ownScouting && <th className="px-4 py-2 font-medium">{ownScouting.name}</th>}
                <th className="px-4 py-2 font-medium">{tr('Tendency')}</th>
              </tr>
            </thead>
            <tbody className="text-body">
              {scouting.maps.map((map) => (
                <tr key={map.mapName} className="border-b border-line last:border-0">
                  <td className="px-4 py-2 text-ink">
                    <MapPhoto mapName={map.mapName} className="mr-3 inline-block h-8 w-14 rounded align-middle" />
                    {map.matches > 0 ? (
                      <>
                        <Link to={`/teams/${scouting.id}/dossier/${map.mapName}`} className="underline">
                          {formatMapName(map.mapName)}
                        </Link>
                        <Link to={`/teams/${scouting.id}/openings/${map.mapName}`} className="ml-3 text-xs text-muted underline">
                          {tr('Openings')}
                        </Link>
                        <Link to={`/teams/${scouting.id}/duels/${map.mapName}`} className="ml-3 text-xs text-muted underline">
                          {tr('Duels')}
                        </Link>
                        <Link to={`/teams/${scouting.id}/grenades/${map.mapName}`} className="ml-3 text-xs text-muted underline">
                          {tr('Grenades')}
                        </Link>
                        <Link to={quizPath(scouting.id, map.mapName)} className="ml-3 text-xs text-muted underline">
                          {tr('Quiz')}
                        </Link>
                      </>
                    ) : (
                      formatMapName(map.mapName)
                    )}
                  </td>
                  <td className="px-4 py-2">{scouting.reliable ? percent(map.pickProbability) : <span className="text-warn">{approximately(map.pickProbability)}</span>}</td>
                  <td className="px-4 py-2">{formatWins(map)}</td>
                  {ownScouting && (
                    <td className="px-4 py-2">{formatWins(ownScouting.maps.find((own) => own.mapName === map.mapName))}</td>
                  )}
                  <td className="px-4 py-2">
                    {TENDENCY_LABELS[map.tendency] && (
                      <span className={`rounded px-2 py-1 text-xs ${TENDENCY_STYLES[map.tendency]}`}>{TENDENCY_LABELS[map.tendency]}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <ChangesPanel teamId={scouting.id} query={anyDateQuery} />

        <section className="card">
          <h2 className="border-b border-line px-4 py-3 block-title">{tr('Players to watch')}</h2>
          {scouting.players.length === 0 && (
            <p className="px-4 py-3 text-sm text-body">
              {tr('No demo of this team yet. Send some from the')}{' '}
              <Link to="/demos" className="underline">
                {tr('demos page')}
              </Link>
              {tr(': with at least 3 of its players in the roster, it is recognised by itself.')}
            </p>
          )}
          <ul>
            {scouting.players.slice(0, KEY_PLAYERS).map((player) => (
              <li key={player.playerId} className="space-y-1 border-b border-line px-4 py-3 text-sm last:border-0">
                <div className="flex justify-between gap-4 text-body">
                  <Link to={`/players/${player.playerId}`} className="text-ink underline">
                    {player.playerName}
                  </Link>
                  <span>
                    {tr('{adr} ADR, {kpr} KPR', { adr: player.metrics.adr.toFixed(0), kpr: player.metrics.kpr.toFixed(2) })}
                  </span>
                </div>
                {habits[player.playerId] && <HabitVerdictList verdicts={habits[player.playerId].overall} rounds={habits[player.playerId].rounds} />}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}

const ProtectedTeamScoutingPage = withAuth(TeamScoutingPage)

export default ProtectedTeamScoutingPage
