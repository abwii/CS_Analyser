import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { fetchTeamDashboard, fetchTeams } from '../api/teams'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { MetricsDashboard } from '../components/MetricsDashboard'
import { MetricsGuide } from '../components/MetricsGuide'
import { RadarChart } from '../components/RadarChart'
import { TeamworkPanel } from '../components/TeamworkPanel'
import { TeamMembersPanel } from '../components/TeamMembersPanel'
import { withAuth } from '../hoc/withAuth'
import type { Team, TeamDashboard, TeamPlayerLine, TeamRecord } from '../types'

function formatRecord(record: TeamRecord): string {
  const draws = record.draws > 0 ? `, ${record.draws} drawn` : ''
  return `${record.wins} won, ${record.losses} lost${draws}`
}

function PlayerSelect({ label, value, players, onChange }: {
  label: string
  value: string
  players: TeamPlayerLine[]
  onChange: (id: string) => void
}) {
  return (
    <label className="text-sm text-slate-600">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 text-sm"
      >
        {players.map((player) => (
          <option key={player.playerId} value={player.playerId}>
            {player.playerName}
          </option>
        ))}
      </select>
    </label>
  )
}

function TeamPage() {
  const { teamId } = useParams<{ teamId: string }>()
  const [dashboard, setDashboard] = useState<TeamDashboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [types, setTypes] = useState('')
  const [team, setTeam] = useState<Team | null>(null)
  const [playerAId, setPlayerAId] = useState('')
  const [playerBId, setPlayerBId] = useState('')

  useEffect(() => {
    if (!teamId) {
      return
    }
    let cancelled = false
    fetchTeamDashboard(teamId, types)
      .then((data) => {
        if (!cancelled) {
          setDashboard(data)
          setPlayerAId(data.players[0]?.playerId ?? '')
          setPlayerBId(data.players[1]?.playerId ?? '')
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load team')
        }
      })
    return () => {
      cancelled = true
    }
  }, [teamId, types])

  useEffect(() => {
    let cancelled = false
    fetchTeams()
      .then((teams) => {
        if (!cancelled) {
          setTeam(teams.find((item) => item.id === teamId) ?? null)
        }
      })
      // The stats above already report a team that cannot be opened.
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [teamId])

  if (error) {
    return <div className="p-8 text-sm text-red-600">{error}</div>
  }
  if (!dashboard) {
    return <div className="p-8 text-sm text-slate-400">Loading team</div>
  }

  const playerA = dashboard.players.find((player) => player.playerId === playerAId)
  const playerB = dashboard.players.find((player) => player.playerId === playerBId)

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-semibold text-slate-900">{dashboard.name}</h1>
            <MatchTypeFilter value={types} onChange={setTypes} />
          </div>
          <p className="text-sm text-slate-500">
            {dashboard.record.matches} matches: {formatRecord(dashboard.record)}
          </p>
          {team?.role === 'visitor' && <p className="text-sm text-slate-600">This is an example. You can look at everything, and change nothing.</p>}
          <p className="flex flex-wrap gap-4 text-sm text-slate-600">
            <Link to={`/teams/${dashboard.id}/strats`} className="underline">
              Strat book
            </Link>
            {team && !team.ownerTeamId && (
              <Link to={`/teams/${dashboard.id}/training`} className="underline">
                Training and goals
              </Link>
            )}
            {team?.ownerTeamId && (
              <Link to={`/teams/${dashboard.id}/scouting`} className="underline">
                Prepare a match against this team
              </Link>
            )}
          </p>
        </header>

        {!dashboard.averages && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
            {types ? 'No demo of this type is linked to this team.' : 'No demo is linked to this team yet.'} Demos with at least 3 roster members are linked automatically, others can be tagged
            from the <Link to="/demos" className="underline">demos page</Link>.
          </p>
        )}

        {dashboard.averages && (
          <>
            <TeamworkPanel teamId={dashboard.id} types={types} />

            <MetricsDashboard metrics={dashboard.averages} />

            <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Players</h2>
                <p className="text-xs text-slate-400">Averages over the matches played with this team only</p>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    {['Player', 'Matches', 'KPR', 'DPR', 'KAST', 'Impact', 'ADR'].map((heading) => (
                      <th key={heading} className="px-4 py-2 font-medium">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-slate-600">
                  {dashboard.players.map((player) => (
                    <tr key={player.playerId} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2">
                        <Link to={`/players/${player.playerId}`} className="text-slate-800 underline">
                          {player.playerName}
                        </Link>
                        {!player.member && <span className="ml-2 text-xs text-slate-400">not in roster</span>}
                      </td>
                      <td className="px-4 py-2">{player.matches}</td>
                      <td className="px-4 py-2">{player.metrics.kpr.toFixed(2)}</td>
                      <td className="px-4 py-2">{player.metrics.dpr.toFixed(2)}</td>
                      <td className="px-4 py-2">{player.metrics.kast.toFixed(0)}%</td>
                      <td className="px-4 py-2">{player.metrics.impact.toFixed(2)}</td>
                      <td className="px-4 py-2">{player.metrics.adr.toFixed(0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <MetricsGuide />
            </section>

            {playerA && playerB && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Compare players</h2>
                <div className="flex flex-wrap gap-4">
                  <PlayerSelect label="Player" value={playerAId} players={dashboard.players} onChange={setPlayerAId} />
                  <PlayerSelect label="Against" value={playerBId} players={dashboard.players} onChange={setPlayerBId} />
                </div>
                <RadarChart playerA={playerA} playerB={playerB} />
              </section>
            )}

            <section className="rounded-lg border border-slate-200 bg-white">
              <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Matches by map</h2>
              <ul>
                {dashboard.maps.map((map) => (
                  <li key={map.mapName} className="flex justify-between border-b border-slate-100 px-4 py-2 text-sm text-slate-600 last:border-0">
                    <span className="text-slate-800">{map.mapName || 'Unknown map'}</span>
                    <span>{formatRecord(map)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        {team && !team.ownerTeamId && team.role !== 'visitor' && <TeamMembersPanel key={team.id} team={team} />}
      </div>
    </div>
  )
}

const ProtectedTeamPage = withAuth(TeamPage)

export default ProtectedTeamPage
