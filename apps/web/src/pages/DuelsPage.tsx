import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { fetchDuels } from '../api/duels'
import { fetchTeamDashboard } from '../api/teams'
import { DuelRadar, LOST_COLOR, WON_COLOR } from '../components/DuelRadar'
import { MapPhoto } from '../components/MapPhoto'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { PageError, PageLoading } from '../components/PageState'
import { ShareFigure } from '../components/RoundFigure'
import { RoundsDialog } from '../components/RoundsDialog'
import { withAuth } from '../hoc/withAuth'
import { ANY_DUEL, balanceOf, duelPlayers, duelReplay, duelZones, filterDuels } from '../lib/duels'
import type { DuelFilters } from '../lib/duels'
import { useMatchFilter } from '../lib/matchFilter'
import { useMapView } from '../lib/radarCanvas'
import { SIDE_LABELS, formatCallout, formatClock, formatMapName, formatRounds } from '../lib/rounds'
import { WEAPON_CLASS_LABELS, weaponClass, weaponLabel } from '../lib/weapons'
import type { WeaponClass } from '../lib/weapons'
import type { DuelReport, Side, TeamMapRecord } from '../types'

type View = 'duels' | 'zones' | 'awp'
const VIEWS: { value: View; label: string }[] = [
  { value: 'duels', label: 'Every duel' },
  { value: 'zones', label: 'Won and lost zones' },
  { value: 'awp', label: 'AWP' },
]

/** More zones than this are only seen once. */
const LISTED = 12

/** Where a team kills and dies on a map. */
function DuelsPage() {
  const { teamId = '', mapName = '' } = useParams<{ teamId: string; mapName: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { types, setTypes, query } = useMatchFilter()
  const [report, setReport] = useState<DuelReport | null>(null)
  const [maps, setMaps] = useState<TeamMapRecord[]>([])
  const [filters, setFilters] = useState<DuelFilters>({ ...ANY_DUEL, player: searchParams.get('player') ?? '' })
  const [zone, setZone] = useState('')
  const [mode, setMode] = useState<View>(searchParams.get('view') === 'awp' ? 'awp' : 'duels')
  const [shown, setShown] = useState<{ title: string; rounds: number[]; seconds?: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchDuels(teamId, mapName, query), fetchTeamDashboard(teamId, query)]).then(
      ([duels, dashboard]) => {
        if (!cancelled) {
          setReport(duels)
          setMaps(dashboard.maps.filter((record) => record.mapName !== ''))
          setError(null)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'failed to load the duels'),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, mapName, query])

  const view = useMapView(report)
  const awp = mode === 'awp'
  const kept = useMemo(() => (report ? filterDuels(report, awp ? { ...filters, weapon: 'awp', result: 'won' } : filters) : []), [report, filters, awp])
  const zones = useMemo(() => duelZones(kept, report?.minSample ?? 0), [kept, report])
  const duels = useMemo(() => (zone ? kept.filter((duel) => duel.callout === zone) : kept), [kept, zone])
  const posts = useMemo(
    () => (report?.posts ?? []).filter((post) => (!filters.player || post.player === filters.player) && (!filters.side || post.side === filters.side)),
    [report, filters.player, filters.side],
  )
  const labels = useMemo(
    () => posts.filter((post) => post.held.percent !== null && post.held.percent >= 20).map((post) => ({ at: post.at, text: `${post.held.percent}%` })),
    [posts],
  )

  if (error && !report) {
    return <PageError message={error} />
  }
  if (!report || !view) {
    return <PageLoading label="Loading the duels" />
  }

  const change = (next: Partial<DuelFilters>) => {
    setZone('')
    setFilters((current) => ({ ...current, ...next }))
  }
  const map = formatMapName(mapName)
  const won = kept.filter((duel) => duel.won).length
  const weapons = [...new Set(report.duels.map((duel) => duel.weapon))].sort((a, b) => weaponLabel(a).localeCompare(weaponLabel(b)))
  const classes = [...new Set(weapons.map(weaponClass))]
  const wantedPlayer = filters.player ? report.names[filters.player] : ''

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <MapPhoto mapName={mapName} className="h-14 w-24 rounded" />
          <div className="min-w-60 flex-1">
            <h1>
              Duels of {wantedPlayer || report.name} on {map}
            </h1>
            <p className="text-sm text-muted">
              {formatRounds(report.rounds.length)} over {report.matches} {report.matches === 1 ? 'match' : 'matches'}. No percentage under {report.minSample}{' '}
              duels.{' '}
              <Link to={`/teams/${teamId}/dossier/${mapName}`} className="underline">
                Dossier
              </Link>{' '}
              <Link to={`/teams/${teamId}/openings/${mapName}`} className="ml-2 underline">
                Openings step by step
              </Link>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Map" value={mapName} onChange={(event) => navigate(`/teams/${teamId}/duels/${event.target.value}`)} className="field">
              {!maps.some((record) => record.mapName === mapName) && <option value={mapName}>{map}</option>}
              {maps.map((record) => (
                <option key={record.mapName} value={record.mapName}>
                  {formatMapName(record.mapName)} ({record.matches})
                </option>
              ))}
            </select>
            <MatchTypeFilter value={types} onChange={setTypes} />
          </div>
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}

        {report.duels.length === 0 ? (
          <p className="rounded-lg border border-warn-line bg-warn-soft p-4 text-sm text-warn">
            No duel of {report.name} on {map} in these matches. Demos added before duels were recorded have to be reprocessed from the{' '}
            <Link to="/demos" className="underline">
              demos page
            </Link>
            .
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 card px-4 py-3">
              <div className="flex overflow-hidden rounded border border-line-strong" role="group" aria-label="View">
                {VIEWS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={mode === option.value}
                    onClick={() => {
                      setMode(option.value)
                      setZone('')
                    }}
                    className={`px-3 py-1.5 text-sm ${mode === option.value ? 'bg-accent text-on-accent' : 'bg-surface text-body'}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <select aria-label="Player" value={filters.player} onChange={(event) => change({ player: event.target.value })} className="field">
                <option value="">Every player</option>
                {duelPlayers(report.duels).map(({ player, duels: count }) => (
                  <option key={player} value={player}>
                    {report.names[player]} ({count})
                  </option>
                ))}
              </select>
              <select aria-label="Side" value={filters.side} onChange={(event) => change({ side: event.target.value as Side | '' })} className="field">
                <option value="">Both sides</option>
                <option value="t">T side</option>
                <option value="ct">CT side</option>
              </select>
              {!awp && (
                <>
                  <select aria-label="Weapon of the kill" value={filters.weapon} onChange={(event) => change({ weapon: event.target.value })} className="field">
                    <option value="">Any weapon</option>
                    <optgroup label="Kind">
                      {(Object.keys(WEAPON_CLASS_LABELS) as WeaponClass[])
                        .filter((kind) => classes.includes(kind))
                        .map((kind) => (
                          <option key={kind} value={`class:${kind}`}>
                            {WEAPON_CLASS_LABELS[kind]}
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Weapon">
                      {weapons.map((weapon) => (
                        <option key={weapon} value={weapon}>
                          {weaponLabel(weapon)}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  {mode === 'duels' && (
                    <select aria-label="Result" value={filters.result} onChange={(event) => change({ result: event.target.value as DuelFilters['result'] })} className="field">
                      <option value="">Kills and deaths</option>
                      <option value="won">Kills only</option>
                      <option value="lost">Deaths only</option>
                    </select>
                  )}
                  <label className="flex items-center gap-1.5 text-sm text-body">
                    <input type="checkbox" checked={filters.first} onChange={(event) => change({ first: event.target.checked })} />
                    First duel of the round
                  </label>
                </>
              )}
            </div>

            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="space-y-2">
                <div className={view.levels.length > 1 ? 'grid gap-2 sm:grid-cols-2' : ''}>
                  {view.levels.map((level) => (
                    <figure key={level.name}>
                      <DuelRadar
                        view={view}
                        level={level}
                        duels={duels}
                        zones={mode === 'zones' ? zones : undefined}
                        labels={awp ? labels : undefined}
                        names={report.names}
                        onOpen={(duel) => navigate(duelReplay(report, duel))}
                        onZone={(callout) => {
                          setZone(callout)
                          setMode('duels')
                        }}
                      />
                      {level.name && <figcaption className="text-center text-xs text-muted">{level.name}</figcaption>}
                    </figure>
                  ))}
                </div>
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                  {mode === 'zones' ? (
                    <span>Share of the duels won from each place, bigger where there are more. Under {report.minSample} duels, how many were won out of how many. Click one to see its duels.</span>
                  ) : (
                    <>
                      <span className="flex items-center gap-1.5">
                        <svg viewBox="0 0 12 12" aria-hidden className="size-3">
                          <circle cx={6} cy={6} r={5} fill={WON_COLOR} stroke="#0b1220" />
                        </svg>
                        {awp ? 'Stood here with the AWP' : 'Killed from here'}
                      </span>
                      {!awp && (
                        <span className="flex items-center gap-1.5">
                          <svg viewBox="0 0 12 12" aria-hidden className="size-3">
                            <path d="M2 2l8 8M10 2l-8 8" stroke={LOST_COLOR} strokeWidth={2.5} />
                          </svg>
                          Died here
                        </span>
                      )}
                      <span>The line goes to the enemy.{awp && ' The rings are the places held most, with how often.'} Click a point to watch the duel.</span>
                    </>
                  )}
                </p>
              </div>

              <div className="space-y-4">
                {awp && (
                  <section className="card">
                    <header className="px-4 py-3">
                      <h2 className="text-sm font-semibold text-ink">Places held with the AWP</h2>
                      <p className="text-xs text-muted">At least 4 seconds in the same place, among the rounds where the player had it.</p>
                    </header>
                    {posts.length === 0 ? (
                      <p className="px-4 pb-3 text-sm text-muted">Nobody held a place with an AWP in these rounds.</p>
                    ) : (
                      <table className="w-full text-left text-sm text-body">
                        <thead className="text-xs text-muted">
                          <tr className="border-y border-line">
                            <th className="px-4 py-1.5 font-medium">Player</th>
                            <th className="px-2 py-1.5 font-medium">Place</th>
                            <th className="px-4 py-1.5 font-medium">Rounds</th>
                          </tr>
                        </thead>
                        <tbody>
                          {posts.slice(0, LISTED).map((post) => (
                            <tr key={`${post.player} ${post.side} ${post.callout}`} className="border-b border-line last:border-0">
                              <td className="px-4 py-1.5 text-ink">{report.names[post.player]}</td>
                              <td className="px-2 py-1.5">
                                {formatCallout(post.callout)}
                                <span className="block text-xs text-muted">
                                  {SIDE_LABELS[post.side]}, around {formatClock(post.seconds)}
                                </span>
                              </td>
                              <td className="px-4 py-1.5">
                                <ShareFigure
                                  share={post.held}
                                  title={`${report.names[post.player]} with the AWP, ${formatCallout(post.callout)}`}
                                  seconds={post.seconds}
                                  onShow={(title, rounds, seconds) => setShown({ title, rounds, seconds })}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>
                )}

                <section className="card">
                  <header className="flex items-start justify-between gap-2 px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold text-ink">{awp ? 'Where the AWP kills from' : 'Zones'}</h2>
                      <p className="text-xs text-muted">
                        {awp ? `${kept.length} kills.` : `${won} won, ${kept.length - won} lost.`} Click a zone to see only its duels.
                      </p>
                    </div>
                    {zone && (
                      <button type="button" onClick={() => setZone('')} className="btn btn-sm">
                        All zones
                      </button>
                    )}
                  </header>
                  {zones.length === 0 ? (
                    <p className="px-4 pb-3 text-sm text-muted">No duel with these filters.</p>
                  ) : (
                    <ul className="border-t border-line text-sm">
                      {zones.slice(0, LISTED).map((item) => {
                        const balance = balanceOf(item.percent)
                        return (
                          <li key={item.callout} className="border-b border-line last:border-0">
                            <button
                              type="button"
                              aria-pressed={zone === item.callout}
                              onClick={() => {
                                setZone(zone === item.callout ? '' : item.callout)
                                setMode(awp ? 'awp' : 'duels')
                              }}
                              className={`flex w-full items-center gap-3 px-4 py-1.5 text-left hover:bg-sunken ${zone === item.callout ? 'bg-accent-soft' : ''}`}
                            >
                              <span className="flex-1 text-ink">{item.callout ? formatCallout(item.callout) : 'Unnamed place'}</span>
                              {awp ? (
                                <span className="text-muted">
                                  {item.duels.length} {item.duels.length === 1 ? 'kill' : 'kills'}
                                </span>
                              ) : (
                                <>
                                  <span className="text-xs text-muted">
                                    {item.won} won, {item.duels.length - item.won} lost
                                  </span>
                                  <span
                                    className={`w-10 text-right font-medium ${balance === 'good' ? 'text-good' : balance === 'bad' ? 'text-bad' : 'text-body'}`}
                                  >
                                    {item.percent === null ? '' : `${item.percent}%`}
                                  </span>
                                </>
                              )}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </div>
      {shown && (
        <RoundsDialog title={shown.title} rounds={shown.rounds.map((position) => report.rounds[position])} seconds={shown.seconds} onClose={() => setShown(null)} />
      )}
    </div>
  )
}

const ProtectedDuelsPage = withAuth(DuelsPage)

export default ProtectedDuelsPage
