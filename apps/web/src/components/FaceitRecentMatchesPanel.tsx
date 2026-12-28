import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchTeams } from '../api/teams'
import { fetchFaceitRecentMatches, importFaceitMatch } from '../api/players'
import { getSessionToken } from '../lib/auth'
import { canManage } from '../lib/teamRoles'
import type { FaceitRecentMatches, Team } from '../types'

interface FaceitRecentMatchesPanelProps {
  playerId: string
}

type ImportState = 'idle' | 'importing' | 'queued' | 'error'

export function FaceitRecentMatchesPanel({ playerId }: FaceitRecentMatchesPanelProps) {
  const [matches, setMatches] = useState<FaceitRecentMatches | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [teams, setTeams] = useState<Team[]>([])
  const [chosenTeamId, setChosenTeamId] = useState<string | null>(null)
  const [importState, setImportState] = useState<Record<string, ImportState>>({})

  useEffect(() => {
    let cancelled = false

    fetchFaceitRecentMatches(playerId)
      .then((data) => {
        if (!cancelled) {
          setMatches(data)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load faceit matches')
        }
      })

    return () => {
      cancelled = true
    }
  }, [playerId])

  useEffect(() => {
    if (!getSessionToken()) {
      return
    }
    let cancelled = false
    fetchTeams()
      .then((data) => {
        if (!cancelled) {
          setTeams(data.filter((team) => !team.ownerTeamId && canManage(team.role)))
        }
      })
      // The matches stay readable without the import buttons.
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const teamId = chosenTeamId ?? teams[0]?.id ?? ''

  function handleImport(matchId: string) {
    setImportState((current) => ({ ...current, [matchId]: 'importing' }))
    importFaceitMatch(playerId, matchId, teamId)
      .then(() => setImportState((current) => ({ ...current, [matchId]: 'queued' })))
      .catch(() => setImportState((current) => ({ ...current, [matchId]: 'error' })))
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Faceit recent matches</h2>
        {matches?.available && matches.faceitNickname && (
          <span className="text-sm text-slate-500">{matches.faceitNickname}</span>
        )}
        {teams.length > 1 && (
          <label className="text-xs text-slate-500">
            Import for
            <select
              value={teamId}
              onChange={(event) => setChosenTeamId(event.target.value)}
              className="ml-2 rounded border border-slate-300 bg-white px-2 py-1"
            >
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}

      {!error && !matches && <p className="px-4 py-3 text-sm text-slate-400">Loading faceit matches</p>}

      {!error && matches && !matches.available && (
        <p className="px-4 py-3 text-sm text-slate-400">No linked faceit account found for this player</p>
      )}

      {!error && matches?.available && matches.matches.length === 0 && (
        <p className="px-4 py-3 text-sm text-slate-400">No recent matches with a known map</p>
      )}

      {!error && matches?.available && matches.matches.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Map</th>
                <th className="px-4 py-2 font-medium">Result</th>
                <th className="px-4 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {matches.matches.map((match) => {
                const state = importState[match.matchId] ?? 'idle'
                return (
                  <tr key={match.matchId} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2 text-slate-800">{match.map}</td>
                    <td className={`px-4 py-2 ${match.won ? 'text-emerald-600' : 'text-red-600'}`}>
                      {match.won ? 'Won' : 'Lost'}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {teams.length === 0 ? null : match.demoAvailable ? (
                        state === 'queued' ? (
                          <Link to="/demos" className="text-xs text-emerald-600 hover:underline">
                            Queued, see Demos
                          </Link>
                        ) : (
                          <button
                            type="button"
                            disabled={state === 'importing'}
                            onClick={() => handleImport(match.matchId)}
                            className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            {state === 'importing' ? 'Importing...' : state === 'error' ? 'Retry import' : 'Analyse'}
                          </button>
                        )
                      ) : (
                        <Link
                          to="/demos"
                          title="Faceit did not expose a direct demo download for this match - upload the .dem manually"
                          className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Analyse
                        </Link>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
