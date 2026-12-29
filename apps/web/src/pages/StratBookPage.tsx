import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { addClassicStrats, deleteStrat, fetchStratAccuracy, fetchStratBook } from '../api/strats'
import { fetchTeamMembers, fetchTeams } from '../api/teams'
import { PracticeExport } from '../components/PracticeExport'
import { StratSteps } from '../components/StratSteps'
import { withAuth } from '../hoc/withAuth'
import { replayPath } from '../lib/replay'
import { MapPhoto } from '../components/MapPhoto'
import { SIDE_LABELS, formatCallout, formatMapName } from '../lib/rounds'
import { describeAccuracy } from '../lib/recognition'
import { describeStrat } from '../lib/strats'
import { canManage } from '../lib/teamRoles'
import type { Side, Strat, StratBook, Team } from '../types'
import { tr } from '../lib/i18n'

function StratCard({ strat, teamId, names, actions }: { strat: Strat; teamId: string; names: Record<string, string>; actions?: React.ReactNode }) {
  const [practising, setPractising] = useState(false)
  return (
    <details className="card text-sm">
      <summary className="cursor-pointer px-4 py-3">
        <span className="font-medium text-ink">{strat.name}</span>
        <span className="ml-3 text-xs text-muted">{describeStrat(strat)}</span>
      </summary>
      <div className="space-y-3 border-t border-line px-4 py-3">
        {strat.description && <p className="text-body">{strat.description}</p>}
        {strat.counter && (
          <p className="text-body">
            <span className="font-medium text-ink">{tr('To beat it:')}</span> {strat.counter}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {strat.roles.map((role, index) => (
            <section key={index} className="rounded border border-line p-3 text-xs text-body">
              <h3 className="text-sm font-medium text-ink">{role.name || tr('Player {index}', { index: index + 1 })}</h3>
              <p className="text-muted">
                {[role.playerId && (names[role.playerId] ?? tr('No longer in the roster')), formatCallout(role.zone)].filter(Boolean).join(', ')}
              </p>
              {role.task && <p className="my-1 text-ink">{role.task}</p>}
              <StratSteps steps={role.steps} />
            </section>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-body">
          {strat.source && (
            <Link to={replayPath(strat.source.demoId, strat.source.round)} className="underline">
              {tr('Watch the round it comes from')}
            </Link>
          )}
          {strat.roles.length > 0 && (
            <button type="button" aria-expanded={practising} onClick={() => setPractising(!practising)} className="underline">
              {tr('Repeat it on a server')}
            </button>
          )}
          {actions}
        </div>
        {practising && <PracticeExport teamId={teamId} strat={strat} />}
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

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load the strat book'))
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
    return <div className={`p-8 text-sm ${error ? 'text-bad' : 'text-muted'}`}>{error ?? tr('Loading the strat book')}</div>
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
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-3">
          <div>
            <h1>
              {team.ownerTeamId ? tr('What {name} plays', { name: team.name }) : tr('Strat book of {name}', { name: team.name })}
            </h1>
            <p className="text-sm text-muted">
              {team.ownerTeamId
                ? tr('Strats seen from this opponent. Only your team can read them.')
                : tr('Only the members of the team can read it. Each player finds their part on their own sheet.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <MapPhoto mapName={mapName} className="h-14 w-24 rounded" />
            <label className="text-sm text-body">
              {tr('Map')}{' '}
              <select
                value={mapName}
                onChange={(event) => setSearchParams({ map: event.target.value }, { replace: true })}
                className="field"
              >
                {maps.map((map) => (
                  <option key={map} value={map}>
                    {formatMapName(map)} ({book.strats.filter((strat) => strat.mapName === map).length})
                  </option>
                ))}
              </select>
            </label>
            <Link to={`/teams/${teamId}/openings/${mapName}`} className="text-sm text-body underline">
              {tr('Openings')}
            </Link>
            <Link to={`/teams/${teamId}/grenades/${mapName}`} className="text-sm text-body underline">
              {tr('Grenades')}
            </Link>
            {!team.ownerTeamId && strats.length > 0 && (
              <Link to={`/teams/${teamId}/strats/sheet?map=${mapName}`} className="text-sm text-body underline">
                {tr('Sheet of each player')}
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
                        return added > 0 ? tr('{added} classic plans added. Give each role to a player, and change what you want.', { added }) : tr('You already have them all.')
                      })
                    }
                    className="btn"
                  >
                    {tr('Add the classic plans')}
                  </button>
                )}
                <Link to={`/teams/${teamId}/strats/new?map=${mapName}`} className="btn btn-primary">
                  {tr('New strat')}
                </Link>
              </span>
            )}
          </div>
        </header>

        {strats.length > 0 && (
          <p className="text-xs text-muted">
            {tr('The replay names these strats when a round looks like one. {accuracy}', { accuracy: accuracy || tr('Tell it when it is right or wrong there: it learns from it, and its error rate shows here.') })}
          </p>
        )}
        {error && <p className="text-sm text-bad">{error}</p>}
        {notice && <p className="text-sm text-good">{notice}</p>}

        {strats.length === 0 && (
          <p className="card p-4 text-sm text-body">
            {tr('Nothing on {map} yet.', { map: formatMapName(mapName) })} {!manages && tr('The captain or the coach writes them.')}
            {manages && (
              <>
                {tr('Watch a round from the')}{' '}
                <Link to="/demos" className="underline">
                  {tr('demos page')}
                </Link>{' '}
                {tr('and choose "Save as a strat": places and grenades are filled in.')}
              </>
            )}
          </p>
        )}

        {(['t', 'ct'] as Side[]).map((side) => {
          const ofSide = strats.filter((strat) => strat.side === side)
          return (
            ofSide.length > 0 && (
              <section key={side} className="space-y-2">
                <h2 className="block-title">{tr('{side} side', { side: SIDE_LABELS[side] })}</h2>
                {ofSide.map((strat) => (
                  <StratCard
                    key={strat.id}
                    strat={strat}
                    teamId={teamId}
                    names={names}
                    actions={
                      manages && (
                        <>
                          <Link to={`/teams/${teamId}/strats/${strat.id}`} className="underline">
                            {tr('Edit')}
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
                            className="text-bad underline"
                          >
                            {tr('Delete')}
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
