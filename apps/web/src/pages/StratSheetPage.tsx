import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { fetchStratBook } from '../api/strats'
import { fetchTeamMembers } from '../api/teams'
import { StratSteps } from '../components/StratSteps'
import { withAuth } from '../hoc/withAuth'
import { getSteamId } from '../lib/auth'
import { formatCallout, formatMapName } from '../lib/rounds'
import { describeStrat, sheetOf } from '../lib/strats'
import type { StratBook, TeamMember } from '../types'

const EVERYONE = 'all'

/** One page per player: what they do in each strat of a map. */
function StratSheetPage() {
  const { teamId = '' } = useParams<{ teamId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [book, setBook] = useState<StratBook | null>(null)
  const [members, setMembers] = useState<TeamMember[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchStratBook(teamId), fetchTeamMembers(teamId)])
      .then(([loadedBook, loadedMembers]) => {
        if (!cancelled) {
          setBook(loadedBook)
          setMembers(loadedMembers)
        }
      })
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'failed to load the strats'))
    return () => {
      cancelled = true
    }
  }, [teamId])

  if (!book) {
    return <div className={`p-8 text-sm ${error ? 'text-red-600' : 'text-slate-400'}`}>{error ?? 'Loading the strats'}</div>
  }

  const maps = [...new Set(book.strats.map((strat) => strat.mapName))]
  const mapName = searchParams.get('map') ?? maps[0] ?? ''
  const steamId = getSteamId() ?? ''
  const playerId = searchParams.get('player') ?? (members.some((member) => member.playerId === steamId) ? steamId : EVERYONE)
  const strats = book.strats.filter((strat) => strat.mapName === mapName)
  const shown = members.filter((member) => playerId === EVERYONE || member.playerId === playerId)
  const change = (key: string, value: string) => setSearchParams({ map: mapName, player: playerId, [key]: value }, { replace: true })
  const select = 'rounded border border-slate-300 bg-white px-2 py-1 text-slate-900'

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8 print:min-h-0 print:bg-white print:p-0">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-center gap-3 text-sm text-slate-600 print:hidden">
          <h1 className="mr-auto text-xl font-semibold text-slate-900">What I have to do</h1>
          <select aria-label="Map" value={mapName} onChange={(event) => change('map', event.target.value)} className={select}>
            {maps.map((map) => (
              <option key={map} value={map}>
                {formatMapName(map)}
              </option>
            ))}
          </select>
          <select aria-label="Player" value={playerId} onChange={(event) => change('player', event.target.value)} className={select}>
            <option value={EVERYONE}>Everyone, one page each</option>
            {members.map((member) => (
              <option key={member.playerId} value={member.playerId}>
                {member.name}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => window.print()} className="rounded bg-slate-900 px-3 py-1 text-white">
            Print
          </button>
          <Link to={`/teams/${teamId}/strats?map=${mapName}`} className="underline">
            Back to the book
          </Link>
        </header>

        {shown.map((member) => {
          const lines = sheetOf(strats, member.playerId)
          const missing = strats.length - lines.length
          return (
            <section key={member.playerId} className="space-y-2 print:break-after-page print:last:break-after-auto">
              <h2 className="text-lg font-semibold text-slate-900 print:text-base">
                {member.name}, {formatMapName(mapName)}
              </h2>
              {lines.length === 0 && <p className="text-sm text-slate-500">No role in the strats of this map yet. A captain gives them in the strat book.</p>}
              <ul className="space-y-2 print:columns-2 print:gap-3 print:space-y-0">
                {lines.map(({ strat, role }) => (
                  <li
                    key={strat.id}
                    className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700 print:mb-2 print:break-inside-avoid print:p-2 print:text-[10px]"
                  >
                    <p>
                      <span className="font-medium text-slate-900">{strat.name}</span>
                      <span className="ml-2 text-xs text-slate-500 print:text-[9px]">{describeStrat(strat)}</span>
                    </p>
                    <p className="text-slate-900">{[role.name, formatCallout(role.zone)].filter(Boolean).join(', ')}</p>
                    {role.task && <p className="mb-1">{role.task}</p>}
                    <StratSteps steps={role.steps} />
                  </li>
                ))}
              </ul>
              {lines.length > 0 && missing > 0 && (
                <p className="text-xs text-slate-500">
                  {missing} more {missing === 1 ? 'strat has' : 'strats have'} no role for this player.
                </p>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}

const ProtectedStratSheetPage = withAuth(StratSheetPage)

export default ProtectedStratSheetPage
