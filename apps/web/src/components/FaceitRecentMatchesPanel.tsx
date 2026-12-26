import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchFaceitRecentMatches, importFaceitMatch } from '../api/players'
import type { FaceitRecentMatches } from '../types'

interface FaceitRecentMatchesPanelProps {
  playerId: string
}

type ImportState = 'idle' | 'importing' | 'queued' | 'error'

export function FaceitRecentMatchesPanel({ playerId }: FaceitRecentMatchesPanelProps) {
  const [matches, setMatches] = useState<FaceitRecentMatches | null>(null)
  const [error, setError] = useState<string | null>(null)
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

  function handleImport(matchId: string) {
    setImportState((current) => ({ ...current, [matchId]: 'importing' }))
    importFaceitMatch(playerId, matchId)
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
                      {match.demoAvailable ? (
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
                            {state === 'importing' ? 'Importing...' : state === 'error' ? 'Retry import' : 'Analyser'}
                          </button>
                        )
                      ) : (
                        <Link
                          to="/demos"
                          title="Faceit did not expose a direct demo download for this match - upload the .dem manually"
                          className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Analyser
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
