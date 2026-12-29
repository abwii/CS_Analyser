import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { fetchPlayerHabits } from '../api/players'
import { fetchTeams, fetchTeamScouting } from '../api/teams'
import { HabitVerdictList } from '../components/HabitVerdictList'
import { MapPhoto } from '../components/MapPhoto'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { withAuth } from '../hoc/withAuth'
import type { PlayerHabits, MapScouting, Team, TeamScouting } from '../types'

const KEY_PLAYERS = 5

const TENDENCY_LABELS: Record<MapScouting['tendency'], string> = {
  preferred: 'Often played',
  avoided: 'Avoided, likely ban',
  neutral: '',
  unknown: '',
}

const TENDENCY_STYLES: Record<MapScouting['tendency'], string> = {
  preferred: 'bg-red-50 text-red-800',
  avoided: 'bg-emerald-50 text-emerald-800',
  neutral: '',
  unknown: '',
}

function formatWins(map: MapScouting | undefined): string {
  if (!map || map.matches === 0) {
    return 'Never played'
  }
  return `${map.wins} of ${map.matches} won`
}

function TeamScoutingPage() {
  const { teamId } = useParams<{ teamId: string }>()
  const [scouting, setScouting] = useState<TeamScouting | null>(null)
  const [types, setTypes] = useState('')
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
        setError(err instanceof Error ? err.message : 'failed to load scouting')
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

    fetchTeamScouting(teamId, types)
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
  }, [teamId, types])

  useEffect(() => {
    setOwnScouting(null)
    if (!ownTeamId) {
      return
    }
    let cancelled = false
    fetchTeamScouting(ownTeamId, types)
      .then((data) => {
        if (!cancelled) {
          setOwnScouting(data)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load your team')
        }
      })
    return () => {
      cancelled = true
    }
  }, [ownTeamId, types])

  if (error) {
    return <div className="p-8 text-sm text-red-600">{error}</div>
  }
  if (!scouting) {
    return <div className="p-8 text-sm text-slate-400">Loading scouting</div>
  }

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-semibold text-slate-900">Preparing for {scouting.name}</h1>
            <MatchTypeFilter value={types} onChange={setTypes} />
          </div>
          <p className="text-sm text-slate-500">
            Based on {scouting.matches} matches on the active map pool.{' '}
            <Link to={`/teams/${scouting.id}`} className="underline">
              Team stats
            </Link>
            ,{' '}
            <Link to={`/teams/${scouting.id}/strats`} className="underline">
              strats seen
            </Link>
          </p>
        </header>

        {!scouting.reliable && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Too few matches to call tendencies. Upload more demos of this team from the{' '}
            <Link to="/demos" className="underline">
              demos page
            </Link>
            .
          </p>
        )}

        <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Maps</h2>
              <p className="text-xs text-slate-400">
                Demos do not record vetoes: picks are estimated from how often each map was played and won. Open a map for its dossier, or its openings to see what they do step by step.
              </p>
            </div>
            <label className="text-sm text-slate-600">
              Your team
              <select
                value={ownTeamId}
                onChange={(event) => setOwnTeamId(event.target.value)}
                className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 text-sm"
              >
                <option value="">None</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Map</th>
                <th className="px-4 py-2 font-medium">Pick estimate</th>
                <th className="px-4 py-2 font-medium">{scouting.name}</th>
                {ownScouting && <th className="px-4 py-2 font-medium">{ownScouting.name}</th>}
                <th className="px-4 py-2 font-medium">Tendency</th>
              </tr>
            </thead>
            <tbody className="text-slate-600">
              {scouting.maps.map((map) => (
                <tr key={map.mapName} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2 text-slate-800">
                    <MapPhoto mapName={map.mapName} className="mr-3 inline-block h-8 w-14 rounded align-middle" />
                    {map.matches > 0 ? (
                      <>
                        <Link to={`/teams/${scouting.id}/dossier/${map.mapName}`} className="underline">
                          {map.mapName}
                        </Link>
                        <Link to={`/teams/${scouting.id}/openings/${map.mapName}`} className="ml-3 text-xs text-slate-500 underline">
                          Openings
                        </Link>
                      </>
                    ) : (
                      map.mapName
                    )}
                  </td>
                  <td className="px-4 py-2">{map.pickProbability.toFixed(0)}%</td>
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

        <section className="rounded-lg border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Players to watch</h2>
          {scouting.players.length === 0 && (
            <p className="px-4 py-3 text-sm text-slate-600">
              No demo of this team yet. Send some from the{' '}
              <Link to="/demos" className="underline">
                demos page
              </Link>
              : with at least 3 of its players in the roster, it is recognised by itself.
            </p>
          )}
          <ul>
            {scouting.players.slice(0, KEY_PLAYERS).map((player) => (
              <li key={player.playerId} className="space-y-1 border-b border-slate-100 px-4 py-3 text-sm last:border-0">
                <div className="flex justify-between gap-4 text-slate-600">
                  <Link to={`/players/${player.playerId}`} className="text-slate-800 underline">
                    {player.playerName}
                  </Link>
                  <span>
                    {player.metrics.adr.toFixed(0)} ADR, {player.metrics.kpr.toFixed(2)} KPR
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
