import { useCallback, useEffect, useState } from 'react'
import { FewMatches } from '../components/FewMatches'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { fetchOpenings, fetchStratBook, saveGroup } from '../api/strats'
import { fetchTeamDashboard, fetchTeams } from '../api/teams'
import { MapPhoto } from '../components/MapPhoto'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { OpeningTree } from '../components/OpeningTree'
import { RoundGroups } from '../components/RoundGroups'
import { ShareFigure } from '../components/RoundFigure'
import type { ShowRounds } from '../components/RoundFigure'
import { RoundsDialog } from '../components/RoundsDialog'
import { withAuth } from '../hoc/withAuth'
import { useMatchFilter } from '../lib/matchFilter'
import { buildTree, endings, filterRounds, shareOf, stratsPlayed } from '../lib/openings'
import type { RoundFilters } from '../lib/openings'
import { BUY_LABELS, SIDE_LABELS, formatMapName, formatMatches, formatRounds } from '../lib/rounds'
import { canManage } from '../lib/teamRoles'
import type { OpeningExplorer, RoundGroup, Side, StratBook, TeamMapRecord } from '../types'
import { tr } from '../lib/i18n'

const SELECT = 'field'
const LATEST = [3, 5, 10]

/** Each step of the tree, and when to watch it. */
const STEPS: Record<Side, { note: string; moments: number[] }> = {
  t: { note: tr('Where most players are after 15 seconds, the place they hold before the attack, then the site they get to.'), moments: [10, 20, 30] },
  ct: { note: tr('Who holds what after 15 seconds, where the first duel is, then the site under attack.'), moments: [10, 10, 30] },
}

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="card">
      <header className="px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <p className="text-xs text-muted">{note}</p>
      </header>
      {children}
    </section>
  )
}

function OpeningsPage() {
  const { teamId = '', mapName = '' } = useParams<{ teamId: string; mapName: string }>()
  const navigate = useNavigate()
  const { types, setTypes, query } = useMatchFilter()
  const [filters, setFilters] = useState<RoundFilters>({ side: 't', buy: 'full', opponent: '', matches: 0, score: '', after: '' })
  const [loaded, setLoaded] = useState<{ explorer: OpeningExplorer; book: StratBook } | null>(null)
  const [maps, setMaps] = useState<TeamMapRecord[]>([])
  const [manages, setManages] = useState(false)
  const [shown, setShown] = useState<{ title: string; rounds: number[]; seconds?: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load the openings'))
  const load = useCallback(
    () => Promise.all([fetchOpenings(teamId, mapName, query), fetchStratBook(teamId)]).then(([explorer, book]) => ({ explorer, book })),
    [teamId, mapName, query],
  )

  useEffect(() => {
    let cancelled = false
    load().then(
      (data) => {
        if (!cancelled) {
          setLoaded(data)
          setError(null)
        }
      },
      (err: unknown) => !cancelled && fail(err),
    )
    return () => {
      cancelled = true
    }
  }, [load])

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchTeams(), fetchTeamDashboard(teamId, query)]).then(
      ([teams, dashboard]) => {
        if (!cancelled) {
          setManages(teams.some((team) => team.id === teamId && canManage(team.role)))
          setMaps(dashboard.maps.filter((record) => record.mapName !== ''))
        }
      },
      (err: unknown) => !cancelled && fail(err),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, query])

  if (!loaded) {
    return <div className={`p-8 text-sm ${error ? 'text-bad' : 'text-muted'}`}>{error ?? tr('Loading the openings')}</div>
  }

  const { explorer, book } = loaded
  const map = formatMapName(explorer.mapName)
  const positions = filterRounds(explorer.rounds, filters)
  const tree = buildTree(explorer.rounds, positions)
  const groups = explorer.groups.filter((group) => group.side === filters.side && (!filters.buy || group.buy === filters.buy))
  const played = explorer.rounds.filter((round) => round.side === filters.side && (!filters.buy || round.buy === filters.buy)).length
  const opponents = [...new Set(explorer.rounds.map((round) => round.opponent).filter(Boolean))].sort()
  const strats = stratsPlayed(explorer.rounds, positions).flatMap(({ stratId, rounds }) => {
    const strat = book.strats.find((candidate) => candidate.id === stratId)
    return strat ? [{ strat, rounds }] : []
  })
  const show: ShowRounds = (title, rounds, seconds) => setShown({ title, rounds, seconds })
  const change = (next: Partial<RoundFilters>) => setFilters((current) => ({ ...current, ...next }))
  const shownStrats = shown ? stratsPlayed(explorer.rounds, shown.rounds) : []

  async function nameGroup(group: RoundGroup, name: string) {
    const ordered = [group.typical, ...group.rounds.filter((position) => position !== group.typical)]
    try {
      await saveGroup(teamId, {
        name,
        side: group.side,
        rounds: ordered.map((position) => ({ demoId: explorer.rounds[position].demoId, round: explorer.rounds[position].round })),
      })
      setLoaded(await load())
      setError(null)
    } catch (err) {
      fail(err)
    }
  }

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <MapPhoto mapName={mapName} className="h-14 w-24 rounded" />
          <div className="min-w-60 flex-1">
            <h1>
              {tr('Openings of {name} on {map}', { name: explorer.name, map })}
            </h1>
            <p className="text-sm text-muted">
              {tr('{rounds} over {matches}. Under {minSample} rounds, a share is approximate (≈).', { rounds: formatRounds(explorer.rounds.length), matches: formatMatches(explorer.matches), minSample: explorer.minSample })}{' '}
              <Link to={`/teams/${teamId}/dossier/${mapName}`} className="underline">
                {tr('Dossier')}
              </Link>{' '}
              <Link to={`/teams/${teamId}/duels/${mapName}`} className="ml-2 underline">
                {tr('Duels')}
              </Link>{' '}
              <Link to={`/teams/${teamId}/strats?map=${mapName}`} className="ml-2 underline">
                {tr('Strat book')}
              </Link>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label={tr('Map')} value={mapName} onChange={(event) => navigate(`/teams/${teamId}/openings/${event.target.value}`)} className={SELECT}>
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

        <FewMatches matches={explorer.matches} />

        {error && <p className="text-sm text-bad">{error}</p>}

        {explorer.rounds.length === 0 ? (
          <p className="rounded-lg border border-warn-line bg-warn-soft p-4 text-sm text-warn">
            {tr('No round of {name} on {map} yet. Upload a demo of theirs from the', { name: explorer.name, map })}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>
            {tr(', or reprocess the demos added before rounds were recorded.')}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 card px-4 py-3">
              <div className="flex overflow-hidden rounded border border-line-strong" role="group" aria-label={tr('Side')}>
                {(['t', 'ct'] as Side[]).map((side) => (
                  <button
                    key={side}
                    type="button"
                    aria-pressed={filters.side === side}
                    onClick={() => change({ side })}
                    className={`px-3 py-1 text-sm ${filters.side === side ? 'bg-accent text-on-accent' : 'bg-surface text-body'}`}
                  >
                    {SIDE_LABELS[side]}
                  </button>
                ))}
              </div>
              <select aria-label={tr('Buy')} value={filters.buy} onChange={(event) => change({ buy: event.target.value })} className={SELECT}>
                <option value="">{tr('Any buy')}</option>
                {Object.entries(BUY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {opponents.length > 0 && (
                <select aria-label={tr('Opponent')} value={filters.opponent} onChange={(event) => change({ opponent: event.target.value })} className={SELECT}>
                  <option value="">{tr('Against anyone')}</option>
                  {opponents.map((name) => (
                    <option key={name} value={name}>
                      {tr('Against {name}', { name })}
                    </option>
                  ))}
                </select>
              )}
              <select aria-label={tr('Period')} value={filters.matches} onChange={(event) => change({ matches: Number(event.target.value) })} className={SELECT}>
                <option value={0}>{tr('All matches')}</option>
                {LATEST.filter((count) => count < explorer.matches).map((count) => (
                  <option key={count} value={count}>
                    {tr('Last {count} matches', { count })}
                  </option>
                ))}
              </select>
              <select aria-label={tr('Score')} value={filters.score} onChange={(event) => change({ score: event.target.value as RoundFilters['score'] })} className={SELECT}>
                <option value="">{tr('Any score')}</option>
                <option value="ahead">{tr('Ahead')}</option>
                <option value="level">{tr('Level')}</option>
                <option value="behind">{tr('Behind')}</option>
              </select>
              <select aria-label={tr('Round before')} value={filters.after} onChange={(event) => change({ after: event.target.value as RoundFilters['after'] })} className={SELECT}>
                <option value="">{tr('After any round')}</option>
                <option value="won">{tr('After a round won')}</option>
                <option value="lost">{tr('After a round lost')}</option>
              </select>
            </div>

            <Section title={tr('What they do in {rounds}', { rounds: formatRounds(positions.length) })} note={tr('{note} Click a figure to watch its rounds.', { note: STEPS[filters.side].note })}>
              {positions.length === 0 ? (
                <p className="px-4 pb-3 text-sm text-muted">{tr('No round with these filters. Widen them to see more.')}</p>
              ) : (
                <div className="px-4 pb-3">
                  <p className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line pb-3 text-sm text-body">
                    <span>{filters.side === 't' ? tr('Site they get to:') : tr('Site attacked:')}</span>
                    {endings(explorer.rounds, positions).map((ending) => (
                      <span key={ending.key}>
                        <span className="font-medium text-ink">{ending.label}</span>{' '}
                        <ShareFigure
                          share={shareOf(ending.rounds, positions.length, explorer.minSample)}
                          title={`${SIDE_LABELS[filters.side]}, ${ending.label}`}
                          seconds={STEPS[filters.side].moments[2]}
                          onShow={show}
                        />
                      </span>
                    ))}
                  </p>
                  <OpeningTree branches={tree} rounds={explorer.rounds} minSample={explorer.minSample} moments={STEPS[filters.side].moments} onShow={show} />
                </div>
              )}
            </Section>

            <Section title={tr('What they repeat')} note={tr('Starts that look alike over the first minute, whoever holds each role. The other filters do not apply here.')}>
              <RoundGroups
                key={`${filters.side}-${filters.buy}-${explorer.mapName}`}
                groups={groups}
                rounds={explorer.rounds}
                of={played}
                minSample={explorer.minSample}
                strats={book.strats}
                onShow={show}
                onName={manages ? nameGroup : undefined}
              />
            </Section>

            {strats.length > 0 && (
              <Section title={tr('How to beat them')} note={tr('Strats of the book recognised in these rounds.')}>
                <ul className="space-y-2 px-4 pb-4 text-sm text-body">
                  {strats.map(({ strat, rounds }) => (
                    <li key={strat.id}>
                      <span className="font-medium text-ink">{strat.name}</span> ({formatRounds(rounds)}): {strat.counter || tr('nothing written yet. ')}
                      {!strat.counter && manages && (
                        <Link to={`/teams/${teamId}/strats/${strat.id}`} className="underline">
                          {tr('Write the answer')}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </div>
      {shown && (
        <RoundsDialog
          title={shown.title}
          rounds={shown.rounds.map((position) => explorer.rounds[position])}
          seconds={shown.seconds}
          onClose={() => setShown(null)}
          note={shownStrats.flatMap(({ stratId, rounds }) => {
            const strat = book.strats.find((candidate) => candidate.id === stratId)
            return strat ? [tr('{name} in {rounds}.', { name: strat.name, rounds: formatRounds(rounds) }) + (strat.counter ? ` ${tr('To beat it: {counter}', { counter: strat.counter })}` : '')] : []
          })}
        />
      )}
    </div>
  )
}

const ProtectedOpeningsPage = withAuth(OpeningsPage)

export default ProtectedOpeningsPage
