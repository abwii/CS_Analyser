import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { addClassicStrats, deleteStrat, fetchStratAccuracy, fetchStratBook } from '../api/strats'
import { fetchTeamMembers, fetchTeams } from '../api/teams'
import { StratSteps } from '../components/StratSteps'
import { withAuth } from '../hoc/withAuth'
import { replayPath } from '../lib/replay'
import { MapPhoto } from '../components/MapPhoto'
import { SIDE_LABELS, formatCallout, formatMapName } from '../lib/rounds'
import { describeAccuracy } from '../lib/recognition'
import { describeStrat } from '../lib/strats'
import { canManage } from '../lib/teamRoles'
import type { Side, Strat, StratBook, Team } from '../types'

function StratCard({ strat, names, actions }: { strat: Strat; names: Record<string, string>; actions?: React.ReactNode }) {
  return (
    <details className="rounded-lg border border-slate-200 bg-white text-sm">
      <summary className="cursor-pointer px-4 py-3">
        <span className="font-medium text-slate-900">{strat.name}</span>
        <span className="ml-3 text-xs text-slate-500">{describeStrat(strat)}</span>
      </summary>
      <div className="space-y-3 border-t border-slate-100 px-4 py-3">
        {strat.description && <p className="text-slate-700">{strat.description}</p>}
        {strat.counter && (
          <p className="text-slate-700">
            <span className="font-medium text-slate-900">To beat it:</span> {strat.counter}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {strat.roles.map((role, index) => (
            <section key={index} className="rounded border border-slate-200 p-3 text-xs text-slate-600">
              <h3 className="text-sm font-medium text-slate-900">{role.name || `Player ${index + 1}`}</h3>
              <p className="text-slate-500">
                {[role.playerId && (names[role.playerId] ?? 'No longer in the roster'), formatCallout(role.zone)].filter(Boolean).join(', ')}
              </p>
              {role.task && <p className="my-1 text-slate-800">{role.task}</p>}
              <StratSteps steps={role.steps} />
            </section>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-slate-600">
          {strat.source && (
            <Link to={replayPath(strat.source.demoId, strat.source.round)} className="underline">
              Watch the round it comes from
            </Link>
          )}
          {actions}
        </div>
      </div>
    </details>
  )
}

function StratBookPage() {
  const { teamId = '' } = useParams<{ teamId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [team, setTeam] = useState<Team | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [book, setBook] = useState<StratBook | null>(null)
  const [accuracy, setAccuracy] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'failed to load the strat book')
  const load = useCallback(() => fetchStratBook(teamId).then(setBook, fail), [teamId])

  useEffect(() => {
    let cancelled = false
    void load()
    Promise.all([fetchTeams(), fetchTeamMembers(teamId)])
      .then(([teams, members]) => {
        if (!cancelled) {
          setTeam(teams.find((item) => item.id === teamId) ?? null)
          setNames(Object.fromEntries(members.map((member) => [member.playerId, member.name])))
        }
      })
      .catch((err: unknown) => !cancelled && fail(err))
    // The book is of use without it.
    fetchStratAccuracy(teamId).then(
      (data) => !cancelled && setAccuracy(describeAccuracy(data)),
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [teamId, load])

  if (!book || !team) {
    return <div className={`p-8 text-sm ${error ? 'text-red-600' : 'text-slate-400'}`}>{error ?? 'Loading the strat book'}</div>
  }

  const maps = Object.keys(book.places).sort()
  const mapName = searchParams.get('map') ?? book.strats[0]?.mapName ?? maps[0] ?? ''
  const manages = canManage(team.role)
  const strats = book.strats.filter((strat) => strat.mapName === mapName)

  async function act(action: () => Promise<string | null>) {
    setError(null)
    setNotice(null)
    try {
      const message = await action()
      await load()
      setNotice(message)
    } catch (err) {
      fail(err)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              {team.ownerTeamId ? `What ${team.name} plays` : `Strat book of ${team.name}`}
            </h1>
            <p className="text-sm text-slate-500">
              {team.ownerTeamId
                ? 'Strats seen from this opponent. Only your team can read them.'
                : 'Only the members of the team can read it. Each player finds their part on their own sheet.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <MapPhoto mapName={mapName} className="h-14 w-24 rounded" />
            <label className="text-sm text-slate-600">
              Map{' '}
              <select
                value={mapName}
                onChange={(event) => setSearchParams({ map: event.target.value }, { replace: true })}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-900"
              >
                {maps.map((map) => (
                  <option key={map} value={map}>
                    {formatMapName(map)} ({book.strats.filter((strat) => strat.mapName === map).length})
                  </option>
                ))}
              </select>
            </label>
            <Link to={`/teams/${teamId}/openings/${mapName}`} className="text-sm text-slate-600 underline">
              Openings
            </Link>
            {!team.ownerTeamId && strats.length > 0 && (
              <Link to={`/teams/${teamId}/strats/sheet?map=${mapName}`} className="text-sm text-slate-600 underline">
                Sheet of each player
              </Link>
            )}
            {manages && (
              <span className="ml-auto flex flex-wrap gap-2">
                {!team.ownerTeamId && (
                  <button
                    type="button"
                    onClick={() =>
                      void act(async () => {
                        const { added } = await addClassicStrats(teamId, mapName)
                        return added > 0 ? `${added} classic plans added. Give each role to a player, and change what you want.` : 'You already have them all.'
                      })
                    }
                    className="rounded border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700"
                  >
                    Add the classic plans
                  </button>
                )}
                <Link to={`/teams/${teamId}/strats/new?map=${mapName}`} className="rounded bg-slate-900 px-3 py-1 text-sm font-medium text-white">
                  New strat
                </Link>
              </span>
            )}
          </div>
        </header>

        {strats.length > 0 && (
          <p className="text-xs text-slate-500">
            The replay names these strats when a round looks like one. {accuracy || 'Tell it when it is right or wrong there: it learns from it, and its error rate shows here.'}
          </p>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        {notice && <p className="text-sm text-emerald-700">{notice}</p>}

        {strats.length === 0 && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            Nothing on {formatMapName(mapName)} yet.{' '}
            {!manages && 'The captain or the coach writes them.'}
            {manages && (
              <>
                Watch a round from the{' '}
                <Link to="/demos" className="underline">
                  demos page
                </Link>{' '}
                and choose "Save as a strat": places and grenades are filled in.
              </>
            )}
          </p>
        )}

        {(['t', 'ct'] as Side[]).map((side) => {
          const ofSide = strats.filter((strat) => strat.side === side)
          return (
            ofSide.length > 0 && (
              <section key={side} className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{SIDE_LABELS[side]} side</h2>
                {ofSide.map((strat) => (
                  <StratCard
                    key={strat.id}
                    strat={strat}
                    names={names}
                    actions={
                      manages && (
                        <>
                          <Link to={`/teams/${teamId}/strats/${strat.id}`} className="underline">
                            Edit
                          </Link>
                          <button
                            type="button"
                            onClick={() =>
                              window.confirm(`Delete "${strat.name}"?`) &&
                              void act(async () => {
                                await deleteStrat(teamId, strat)
                                return null
                              })
                            }
                            className="text-red-700 underline"
                          >
                            Delete
                          </button>
                        </>
                      )
                    }
                  />
                ))}
              </section>
            )
          )
        })}
      </div>
    </div>
  )
}

const ProtectedStratBookPage = withAuth(StratBookPage)

export default ProtectedStratBookPage
