import { useEffect, useState } from 'react'
import { FewMatches } from '../components/FewMatches'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PageError, PageLoading } from '../components/PageState'
import { fetchTeamDashboard, fetchTeamDossier } from '../api/teams'
import { ChangesPanel } from '../components/ChangesPanel'
import { LineupNotice } from '../components/LineupNotice'
import { MapPhoto } from '../components/MapPhoto'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { ShareFigure, TimingFigure } from '../components/RoundFigure'
import type { ShowRounds } from '../components/RoundFigure'
import { RoundsDialog } from '../components/RoundsDialog'
import { withAuth } from '../hoc/withAuth'
import { useMatchFilter } from '../lib/matchFilter'
import { BUY_LABELS, GRENADE_LABELS, SIDE_LABELS, formatCallout, formatClock, formatMapName, formatMatches, formatRounds } from '../lib/rounds'
import type { DossierHabit, TeamDossier, TeamMapRecord } from '../types'
import { tr } from '../lib/i18n'

const CELL = 'px-3 py-1.5 align-top print:px-1.5 print:py-0.5'
const HEAD = `${CELL} font-medium`
const SETUP_ZONES = 3

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="overflow-x-auto card print:break-inside-avoid print:overflow-visible">
      <h2 className="px-3 pt-2 print:px-1.5 print:pt-1 print:text-[9px] block-title">{title}</h2>
      {note && <p className="px-3 pb-1 text-xs text-muted print:px-1.5 print:text-[8px]">{note}</p>}
      {children}
    </section>
  )
}

function Table({ columns, children }: { columns: string[]; children: ReactNode }) {
  return (
    <table className="w-full text-left text-sm text-body print:text-[9px]">
      <thead className="border-b border-line text-muted">
        <tr>
          {columns.map((column) => (
            <th key={column} className={HEAD}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">{children}</tbody>
    </table>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-3 py-2 text-sm text-muted print:text-[9px]">{children}</p>
}

/** Seconds around the entry of the attackers, such as +8s. */
function formatDelay(seconds: number): string {
  return `${seconds > 0 ? '+' : ''}${Math.round(seconds)}s`
}

function UtilityTable({ habits, onShow }: { habits: DossierHabit[]; onShow: ShowRounds }) {
  if (habits.length === 0) {
    return <Empty>{tr('No grenade seen three times at the same place and moment')}</Empty>
  }
  return (
    <Table columns={[tr('Grenade'), tr('Lands on'), tr('From'), tr('Thrown at'), tr('Rounds')]}>
      {habits.map((habit) => {
        const title = tr('{grenade} on {place}', { grenade: GRENADE_LABELS[habit.kind], place: formatCallout(habit.zone) })
        return (
          <tr key={`${habit.kind}-${habit.zone}-${habit.earliestSeconds}`} title={habit.players.join(', ')}>
            <td className={`${CELL} text-ink`}>{GRENADE_LABELS[habit.kind]}</td>
            <td className={`${CELL} text-ink`}>{formatCallout(habit.zone)}</td>
            <td className={CELL}>{habit.from ? formatCallout(habit.from) : tr('Unknown')}</td>
            <td className={`${CELL} whitespace-nowrap`}>
              {tr('{time} to {end}', { time: formatClock(habit.earliestSeconds), end: formatClock(habit.latestSeconds) })}
            </td>
            <td className={CELL}>
              <ShareFigure share={habit.share} title={title} seconds={habit.earliestSeconds - 3} onShow={onShow} />
            </td>
          </tr>
        )
      })}
    </Table>
  )
}

function TeamDossierPage() {
  const { teamId = '', mapName = '' } = useParams<{ teamId: string; mapName: string }>()
  const navigate = useNavigate()
  const { types, setTypes, query, anyDateQuery } = useMatchFilter()
  const [maps, setMaps] = useState<TeamMapRecord[]>([])
  const [dossier, setDossier] = useState<TeamDossier | null>(null)
  const [shown, setShown] = useState<{ title: string; rounds: number[]; seconds?: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchTeamDossier(teamId, mapName, query), fetchTeamDashboard(teamId, query)])
      .then(([data, dashboard]) => {
        if (!cancelled) {
          setDossier(data)
          setMaps(dashboard.maps)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load the dossier'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [teamId, mapName, query])

  if (error) {
    return <PageError message={error} />
  }
  if (!dossier) {
    return <PageLoading label={tr('Loading dossier')} />
  }

  const show: ShowRounds = (title, rounds, seconds) => setShown({ title, rounds, seconds })
  const map = formatMapName(dossier.mapName)

  return (
    <div className="min-h-screen p-8 print:min-h-0 print:bg-surface print:p-0">
      <div className="mx-auto max-w-6xl space-y-4 print:max-w-none print:space-y-1.5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <MapPhoto mapName={mapName} className="h-14 w-24 rounded" />
          <div className="min-w-60 flex-1">
            <h1 className="print:text-sm">
              {tr('{name} on {map}', { name: dossier.name, map })}
            </h1>
            <p className="text-sm text-muted print:text-[9px]">
              {tr('{rounds} over {matches}. Under {minSample} rounds, a share is approximate (≈).', { rounds: formatRounds(dossier.rounds.length), matches: formatMatches(dossier.matches), minSample: dossier.minSample })}{' '}
              <Link to={`/teams/${teamId}/scouting`} className="underline print:hidden">
                {tr('Back to the preparation')}
              </Link>{' '}
              <Link to={`/teams/${teamId}/openings/${mapName}`} className="ml-2 underline print:hidden">
                {tr('Openings step by step')}
              </Link>{' '}
              <Link to={`/teams/${teamId}/duels/${mapName}`} className="ml-2 underline print:hidden">
                {tr('Duels on the radar')}
              </Link>{' '}
              <Link to={`/teams/${teamId}/grenades/${mapName}`} className="ml-2 underline print:hidden">
                {tr('Grenades')}
              </Link>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 print:hidden">
            <select
              aria-label={tr('Map')}
              value={dossier.mapName}
              onChange={(event) => navigate(`/teams/${teamId}/dossier/${event.target.value}`)}
              className="field"
            >
              {!maps.some((record) => record.mapName === dossier.mapName) && <option value={dossier.mapName}>{map}</option>}
              {maps
                .filter((record) => record.mapName !== '')
                .map((record) => (
                  <option key={record.mapName} value={record.mapName}>
                    {formatMapName(record.mapName)} ({record.matches})
                  </option>
                ))}
            </select>
            <MatchTypeFilter value={types} onChange={setTypes} />
            <button type="button" onClick={() => window.print()} className="btn btn-primary">
              {tr('Print')}
            </button>
          </div>
        </header>

        <FewMatches matches={dossier.matches} />

        <LineupNotice teamId={teamId} query={query} mapName={mapName} />

        {dossier.rounds.length === 0 ? (
          <p className="rounded-lg border border-warn-line bg-warn-soft p-4 text-sm text-warn">
            {tr('No round of {name} on {map} yet. Upload a demo of theirs from the', { name: dossier.name, map })}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>
            {tr(', or reprocess the demos added before rounds were recorded.')}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-1.5">
            <div className="lg:col-span-2 print:col-span-2">
              <ChangesPanel teamId={teamId} query={anyDateQuery} mapName={mapName} />
            </div>
            <div className="lg:col-span-2 print:col-span-2">
              <Section title={tr('Attacking (T)')} note={tr('Entry: several players on the site. Times count from the end of the freeze time.')}>
                <Table columns={[tr('Buy'), tr('Site'), tr('Chosen'), tr('Won'), tr('Entry'), tr('Plant')]}>
                  {dossier.t.map((plan) =>
                    plan.sites.length === 0 ? (
                      <tr key={plan.buy}>
                        <td className={`${CELL} whitespace-nowrap text-ink`}>{BUY_LABELS[plan.buy]}</td>
                        <td className={CELL} colSpan={2}>
                          {tr('No site reached')}
                        </td>
                        <td className={CELL}>
                          <ShareFigure share={plan.won} title={tr('T {buy}, won', { buy: BUY_LABELS[plan.buy] })} onShow={show} />
                        </td>
                        <td className={CELL} colSpan={2} />
                      </tr>
                    ) : (
                      plan.sites.map((site, index) => {
                        const title = tr('T {buy} on {site}', { buy: BUY_LABELS[plan.buy], site: site.site })
                        return (
                          <tr key={`${plan.buy}-${site.site}`}>
                            <td className={`${CELL} whitespace-nowrap text-ink`}>{index === 0 && BUY_LABELS[plan.buy]}</td>
                            <td className={`${CELL} text-ink`}>{site.site}</td>
                            <td className={CELL}>
                              <ShareFigure share={site.share} title={title} onShow={show} />
                            </td>
                            <td className={CELL}>
                              <ShareFigure share={site.won} title={tr('{title}, won', { title })} onShow={show} />
                            </td>
                            <td className={CELL}>
                              <TimingFigure timing={site.entry} title={tr('{title}, entry', { title })} onShow={show} />
                            </td>
                            <td className={CELL}>
                              <TimingFigure timing={site.plant} title={tr('{title}, plant', { title })} onShow={show} />
                            </td>
                          </tr>
                        )
                      })
                    ),
                  )}
                </Table>
              </Section>
            </div>

            <Section title={tr('Defending (CT)')} note={tr('Areas held 14 to 24 seconds into the round, by at least one player.')}>
              <Table columns={[tr('Buy'), tr('Won'), tr('Areas held')]}>
                {dossier.ct.map((plan) => (
                  <tr key={plan.buy}>
                    <td className={`${CELL} whitespace-nowrap text-ink`}>{BUY_LABELS[plan.buy]}</td>
                    <td className={CELL}>
                      <ShareFigure share={plan.won} title={tr('CT {buy}, won', { buy: BUY_LABELS[plan.buy] })} onShow={show} />
                    </td>
                    <td className={`${CELL} space-x-3`}>
                      {plan.zones.map((zone) => (
                        <span key={zone.zone} className="inline-block">
                          {formatCallout(zone.zone)}{' '}
                          <ShareFigure share={zone.share} title={tr('CT {buy}, {place} held', { buy: BUY_LABELS[plan.buy], place: formatCallout(zone.zone) })} onShow={show} />
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </Table>
            </Section>

            <div className="space-y-4 print:space-y-1.5">
              <Section title={tr('Starting positions')} note={tr('CT full buys, most predictable players first.')}>
                {dossier.setups.length === 0 ? (
                  <Empty>{tr('No CT round with a full buy yet')}</Empty>
                ) : (
                  <Table columns={[tr('Player'), tr('Usual areas')]}>
                    {dossier.setups.map((setup) => (
                      <tr key={setup.playerId}>
                        <td className={`${CELL} text-ink`}>{setup.name}</td>
                        <td className={`${CELL} space-x-3`}>
                          {setup.zones.slice(0, SETUP_ZONES).map((zone) => (
                            <span key={zone.zone} className="inline-block">
                              {formatCallout(zone.zone)}{' '}
                              <ShareFigure share={zone.share} title={tr('{name} starting at {place}', { name: setup.name, place: formatCallout(zone.zone) })} onShow={show} />
                            </span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Section>

              <Section title={tr('Rotations')} note={tr('Defenders who started elsewhere and walk onto the attacked site, from 15 seconds before the entry.')}>
                {dossier.rotations.length === 0 ? (
                  <Empty>{tr('No attack on a site while they defended')}</Empty>
                ) : (
                  <Table columns={[tr('Site attacked'), tr('Help comes'), tr('After the entry')]}>
                    {dossier.rotations.map((rotation) => (
                      <tr key={rotation.site}>
                        <td className={`${CELL} text-ink`}>{rotation.site}</td>
                        <td className={CELL}>
                          <ShareFigure share={rotation.helped} title={tr('Help coming to {site}', { site: rotation.site })} onShow={show} />
                        </td>
                        <td className={CELL}>
                          <TimingFigure timing={rotation.delay} title={tr('Help coming to {site}', { site: rotation.site })} onShow={show} format={formatDelay} />
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Section>
            </div>

            {(['t', 'ct'] as const).map((side) => (
              <Section key={side} title={tr('Repeated utility ({side})', { side: SIDE_LABELS[side] })} note={tr('Same area, within 8 seconds, in at least 3 rounds.')}>
                <UtilityTable habits={dossier.utility.filter((habit) => habit.side === side)} onShow={show} />
              </Section>
            ))}

            <div className="lg:col-span-2 print:col-span-2">
              <Section title={tr('Players')} note={tr('Last alive: left alone against at least one opponent.')}>
                <Table columns={[tr('Player'), tr('AWP as T'), tr('AWP as CT'), tr('First kill'), tr('First death'), tr('Last alive'), tr('Won when last alive')]}>
                  {dossier.players.map((player) => (
                    <tr key={player.playerId}>
                      <td className={`${CELL} text-ink`}>
                        {player.name} <span className="text-muted">({formatRounds(player.rounds)})</span>
                      </td>
                      {(
                        [
                          [tr('AWP as T'), player.awpT],
                          [tr('AWP as CT'), player.awpCt],
                          [tr('first kill'), player.openingKills],
                          [tr('first death'), player.openingDeaths],
                          [tr('last alive'), player.lastAlive],
                          [tr('won when last alive'), player.clutchesWon],
                        ] as const
                      ).map(([label, share]) => (
                        <td key={label} className={CELL}>
                          <ShareFigure share={share} title={`${player.name}, ${label}`} onShow={show} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </Table>
              </Section>
            </div>
          </div>
        )}
      </div>

      {shown && (
        <RoundsDialog
          title={shown.title}
          rounds={shown.rounds.map((index) => dossier.rounds[index])}
          seconds={shown.seconds}
          onClose={() => setShown(null)}
        />
      )}
    </div>
  )
}

const ProtectedTeamDossierPage = withAuth(TeamDossierPage)

export default ProtectedTeamDossierPage
