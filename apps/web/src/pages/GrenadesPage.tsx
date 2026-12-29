import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { fetchGrenadeBook, fetchGrenades } from '../api/grenades'
import { fetchStratBook } from '../api/strats'
import { fetchTeamDashboard, fetchTeams } from '../api/teams'
import { GrenadeBook } from '../components/GrenadeBook'
import { GrenadeRadar } from '../components/GrenadeRadar'
import { LineupCard } from '../components/LineupCard'
import { MapPhoto } from '../components/MapPhoto'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { PageError, PageLoading } from '../components/PageState'
import { withAuth } from '../hoc/withAuth'
import { ANY_GRENADE, filterTargets, lineupKey, throwersOf } from '../lib/lineups'
import type { GrenadeFilters } from '../lib/lineups'
import { useMatchFilter } from '../lib/matchFilter'
import { GRENADE_COLORS, useMapView } from '../lib/radarCanvas'
import { GRENADE_LABELS, formatCallout, formatMapName } from '../lib/rounds'
import { canManage } from '../lib/teamRoles'
import type { GrenadeKind, GrenadeLibrary, SavedGrenade, Side, StratBook, Team } from '../types'
import { tr, trCount } from '../lib/i18n'

const LISTED = 15
const KINDS = Object.keys(GRENADE_LABELS) as GrenadeKind[]

/** Grenades seen on a map, how to throw them again, and those the team keeps. */
function GrenadesPage() {
  const { teamId = '', mapName: asked } = useParams<{ teamId: string; mapName?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { types, setTypes, query } = useMatchFilter()
  const by = searchParams.get('by') === 'all' ? 'all' : 'team'

  const [team, setTeam] = useState<Team | null>(null)
  const [owner, setOwner] = useState<Team | null>(null)
  const [played, setPlayed] = useState<Record<string, number> | null>(null)
  const [saved, setSaved] = useState<SavedGrenade[]>([])
  const [book, setBook] = useState<StratBook | null>(null)
  const [library, setLibrary] = useState<GrenadeLibrary | null>(null)
  const [filters, setFilters] = useState<GrenadeFilters>(ANY_GRENADE)
  const [targetIndex, setTargetIndex] = useState<number | null>(null)
  const [openLineup, setOpenLineup] = useState('')
  const [everything, setEverything] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load the grenades'))

  // What is learnt from an opponent goes in the book of the team that follows it.
  const bookTeamId = owner?.id ?? ''
  const loadBook = useCallback(
    () =>
      bookTeamId
        ? Promise.all([fetchGrenadeBook(bookTeamId), fetchStratBook(bookTeamId)]).then(([grenades, strats]) => {
            setSaved(grenades)
            setBook(strats)
          }, fail)
        : Promise.resolve(),
    [bookTeamId],
  )
  useEffect(() => void loadBook(), [loadBook])

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchTeams(), fetchTeamDashboard(teamId, query)]).then(
      ([teams, dashboard]) => {
        if (cancelled) {
          return
        }
        const found = teams.find((item) => item.id === teamId) ?? null
        setTeam(found)
        setOwner(found?.ownerTeamId ? (teams.find((item) => item.id === found.ownerTeamId) ?? null) : found)
        setPlayed(Object.fromEntries(dashboard.maps.filter((map) => map.mapName !== '').map((map) => [map.mapName, map.matches])))
        if (!found) {
          setError(tr('This team is not one of yours.'))
        }
      },
      (err: unknown) => !cancelled && fail(err),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, query])

  const maps = useMemo(
    () => [...new Set([...Object.keys(played ?? {}), ...Object.keys(book?.places ?? {}), ...saved.map((grenade) => grenade.mapName)])].sort(),
    [played, book, saved],
  )
  const mostPlayed = played && Object.entries(played).sort(([, a], [, b]) => b - a)[0]?.[0]
  const mapName = asked ?? mostPlayed ?? (played ? maps[0] : undefined) ?? ''

  useEffect(() => {
    if (!mapName) {
      return
    }
    let cancelled = false
    fetchGrenades(teamId, mapName, by, query).then(
      (loaded) => {
        if (!cancelled) {
          setLibrary(loaded)
          setTargetIndex(null)
          setOpenLineup('')
          setError(null)
        }
      },
      (err: unknown) => !cancelled && fail(err),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, mapName, by, query])

  const radar = useMemo(() => {
    if (!library) {
      return null
    }
    // Without an image, the map is drawn from where grenades start and land.
    const points = library.targets.flatMap((target) => target.lineups.flatMap((lineup) => [lineup.from, lineup.landed]))
    return { map: library.map, ground: points.map(({ x, y, z }): [number, number, number] => [x, y, z]) }
  }, [library])
  const view = useMapView(radar)
  const targets = useMemo(() => filterTargets(library?.targets ?? [], filters), [library, filters])

  if (!team || !played || (mapName && (!library || !view))) {
    return error ? <PageError message={error} /> : <PageLoading label={tr('Loading the grenades')} />
  }

  const chosen = targetIndex === null ? null : (targets[targetIndex] ?? null)
  const lineup = chosen?.lineups.find((item) => lineupKey(item) === openLineup) ?? null
  const manages = owner !== null && canManage(owner.role)
  const map = formatMapName(mapName)

  function change(next: Partial<GrenadeFilters>) {
    setFilters((current) => ({ ...current, ...next }))
    setTargetIndex(null)
    setOpenLineup('')
  }

  function choose(index: number | null) {
    setTargetIndex(index)
    // The usual way is what one looks for.
    setOpenLineup(index === null || !targets[index] ? '' : lineupKey(targets[index].lineups[0]))
  }

  function changed(message: string) {
    setNotice(message)
    void loadBook()
  }

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <MapPhoto mapName={mapName} className="h-14 w-24 rounded" />
          <div className="min-w-60 flex-1">
            <h1>{tr('Grenades{mapName}', { mapName: mapName && tr(' on {map}', { map }) })}</h1>
            <p className="text-sm text-muted">
              {tr('Choose where a grenade lands to see where it is thrown from, by whom and how. Copy the command to try it on a local server.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label={tr('Map')} value={mapName} onChange={(event) => navigate(`/teams/${teamId}/grenades/${event.target.value}?${searchParams}`)} className="field">
              {!maps.includes(mapName) && <option value={mapName}>{map}</option>}
              {maps.map((name) => (
                <option key={name} value={name}>
                  {formatMapName(name)} ({played[name] ?? 0})
                </option>
              ))}
            </select>
            <MatchTypeFilter value={types} onChange={setTypes} />
          </div>
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}
        {notice && (
          <p role="status" className="text-sm text-good">
            {notice}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 card px-4 py-3">
          <select
            aria-label={tr('Whose grenades')}
            value={by}
            onChange={(event) =>
              setSearchParams(
                (current) => {
                  const next = new URLSearchParams(current)
                  next.set('by', event.target.value)
                  return next
                },
                { replace: true },
              )
            }
            className="field"
          >
            <option value="team">{tr('Thrown by {name}', { name: team.name })}</option>
            <option value="all">{tr('Thrown by anyone in your demos')}</option>
          </select>
          <select aria-label={tr('Kind of grenade')} value={filters.kind} onChange={(event) => change({ kind: event.target.value as GrenadeKind | '' })} className="field">
            <option value="">{tr('Every grenade')}</option>
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {GRENADE_LABELS[kind]}
              </option>
            ))}
          </select>
          <select aria-label={tr('Side')} value={filters.side} onChange={(event) => change({ side: event.target.value as Side | '' })} className="field">
            <option value="">{tr('Both sides')}</option>
            <option value="t">{tr('T side')}</option>
            <option value="ct">{tr('CT side')}</option>
          </select>
          <select aria-label={tr('Player')} value={filters.player} onChange={(event) => change({ player: event.target.value })} className="field">
            <option value="">{tr('Every player')}</option>
            {throwersOf(library?.targets ?? []).map(({ playerId, count }) => (
              <option key={playerId} value={playerId}>
                {library?.names[playerId] ?? tr('Unknown player')} ({count})
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-sm text-body">
            <input type="checkbox" checked={filters.moving} onChange={(event) => change({ moving: event.target.checked })} />
            {tr('Also those thrown on the move')}
          </label>
        </div>

        {library && library.outdated > 0 && (
          <p className="rounded-lg border border-warn-line bg-warn-soft p-3 text-sm text-warn">
            {trCount(library.outdated, '1 of these {matches} matches was processed before throws were recorded. Reprocess it from the', '{count} of these {matches} matches were processed before throws were recorded. Reprocess them from the', { matches: library.matches })}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>{' '}
            {trCount(library.outdated, 'to see its grenades.', 'to see their grenades.')}
          </p>
        )}

        {view && (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="space-y-2">
              <div className={view.levels.length > 1 ? 'grid gap-2 sm:grid-cols-2' : ''}>
                {view.levels.map((level) => (
                  <figure key={level.name}>
                    <GrenadeRadar
                      view={view}
                      level={level}
                      targets={targets}
                      chosen={chosen}
                      lineup={lineup}
                      onTarget={(target) => choose(target && targets.indexOf(target))}
                      onLineup={(item) => setOpenLineup(lineupKey(item))}
                    />
                    {level.name && <figcaption className="text-center text-xs text-muted">{level.name}</figcaption>}
                  </figure>
                ))}
              </div>
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                {KINDS.map((kind) => (
                  <span key={kind} className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="grid size-4 place-items-center rounded-full border border-radar text-[9px] font-bold text-radar"
                      style={{ backgroundColor: GRENADE_COLORS[kind] }}
                    >
                      {GRENADE_LABELS[kind][0]}
                    </span>
                    {GRENADE_LABELS[kind]}
                  </span>
                ))}
                <span>
                  {chosen ? tr('The numbers are how often it is thrown from there. A dashed line is a throw on the move.') : tr('Each point is where grenades land.')}
                </span>
              </p>
            </div>

            <section className="card">
              {chosen ? (
                <>
                  <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold text-ink">
                        {GRENADE_LABELS[chosen.kind]} {chosen.callout ? formatCallout(chosen.callout) : tr('on an unnamed place')}
                      </h2>
                      <p className="text-xs text-muted">
                        {trCount(chosen.count, 'Thrown once', 'Thrown {count} times')}, {trCount(chosen.lineups.length, '1 way to do it.', '{count} ways to do it.')}
                      </p>
                    </div>
                    <button type="button" onClick={() => choose(null)} className="btn btn-sm">
                      {tr('All grenades')}
                    </button>
                  </header>
                  <ul>
                    {chosen.lineups.map((item) => (
                      <LineupCard
                        key={lineupKey(item)}
                        lineup={item}
                        names={library?.names ?? {}}
                        open={lineupKey(item) === openLineup}
                        onOpen={() => setOpenLineup(lineupKey(item) === openLineup ? '' : lineupKey(item))}
                        bookTeamId={manages ? bookTeamId : ''}
                        onSaved={changed}
                      />
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <header className="border-b border-line px-4 py-3">
                    <h2 className="text-sm font-semibold text-ink">{tr('Where grenades land')}</h2>
                    <p className="text-xs text-muted">{tr('The most thrown first. Choose one to see how.')}</p>
                  </header>
                  {targets.length === 0 ? (
                    <p className="px-4 py-3 text-sm text-muted">{tr('No grenade with these filters.')}</p>
                  ) : (
                    <ul className="text-sm">
                      {targets.slice(0, everything ? undefined : LISTED).map((target, index) => (
                        <li key={index} className="border-b border-line last:border-0">
                          <button type="button" onClick={() => choose(index)} className="flex w-full items-center gap-3 px-4 py-1.5 text-left hover:bg-sunken">
                            <span
                              aria-hidden
                              className="grid size-5 shrink-0 place-items-center rounded-full border border-radar text-[10px] font-bold text-radar"
                              style={{ backgroundColor: GRENADE_COLORS[target.kind] }}
                            >
                              {GRENADE_LABELS[target.kind][0]}
                            </span>
                            <span className="flex-1 text-ink">
                              {GRENADE_LABELS[target.kind]} {target.callout ? formatCallout(target.callout) : tr('on an unnamed place')}
                            </span>
                            <span className="text-xs text-muted">
                              {trCount(target.count, 'once', '{count} times')}
                              {target.lineups.length > 1 && tr(', {count} ways', { count: target.lineups.length })}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {targets.length > LISTED && (
                    <button type="button" onClick={() => setEverything(!everything)} className="px-4 py-2 text-xs text-body underline">
                      {everything ? tr('Show fewer') : tr('Show the {count} others', { count: targets.length - LISTED })}
                    </button>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {owner && mapName && (
          <section className="space-y-3 pt-4">
            <h2 className="block-title">{tr('Grenade book of {name}', { name: owner.name })}</h2>
            <GrenadeBook
              teamId={owner.id}
              mapName={mapName}
              grenades={saved.filter((grenade) => grenade.mapName === mapName)}
              strats={(book?.strats ?? []).filter((strat) => strat.mapName === mapName)}
              manages={manages}
              onChange={changed}
            />
          </section>
        )}
      </div>
    </div>
  )
}

const ProtectedGrenadesPage = withAuth(GrenadesPage)

export default ProtectedGrenadesPage
