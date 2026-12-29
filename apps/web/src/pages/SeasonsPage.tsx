import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { fetchMatches } from '../api/matches'
import { createSeason, deleteSeason, fetchSeasonReport, updateSeason } from '../api/seasons'
import { fetchProgress, fetchTeams } from '../api/teams'
import { MapPhoto } from '../components/MapPhoto'
import { PageError, PageLoading } from '../components/PageState'
import { ProgressChart, ProgressLegend } from '../components/ProgressChart'
import { SeasonForm } from '../components/SeasonForm'
import { withAuth } from '../hoc/withAuth'
import { matchQuery, useTeamPage } from '../lib/matchFilter'
import { describeTrend, sortStatistics, statisticLabel } from '../lib/progress'
import { formatMapName } from '../lib/rounds'
import { formatDay, mapsOf, recordOf, seasonAt, seasonName } from '../lib/seasons'
import { canManage } from '../lib/teamRoles'
import type { PlannedMatch, Progress, SeasonInput, SeasonMatch, SeasonReport, Team } from '../types'
import { getLocale, tr, trCount } from '../lib/i18n'

/** Curves shown here. The training page has them all. */
const CURVES = 6

interface Loaded {
  report: SeasonReport
  progress: Progress
  coming: PlannedMatch[]
}

const RESULTS = {
  won: { label: tr('Won'), style: 'bg-good-soft text-good' },
  lost: { label: tr('Lost'), style: 'bg-bad-soft text-bad' },
  drawn: { label: tr('Drawn'), style: 'bg-sunken text-body' },
}

function resultOf({ ownScore, opponentScore }: SeasonMatch) {
  return RESULTS[ownScore > opponentScore ? 'won' : ownScore < opponentScore ? 'lost' : 'drawn']
}

function Figure({ value, label }: { value: string | number; label: string }) {
  return (
    <div>
      <dd className="font-display text-3xl font-semibold tabular-nums text-ink">{value}</dd>
      <dt className="text-xs text-muted">{label}</dt>
    </div>
  )
}

function Results({ report }: { report: SeasonReport }) {
  const record = recordOf(report.results)
  const rounds = report.results.reduce((sum, match) => sum + match.ownScore - match.opponentScore, 0)
  return (
    <>
      <dl className="flex flex-wrap gap-x-10 gap-y-3 card p-4">
        <Figure value={record.matches} label={record.matches === 1 ? tr('map played') : tr('maps played')} />
        <Figure value={record.wins} label={tr('won')} />
        <Figure value={record.losses} label={tr('lost')} />
        {record.draws > 0 && <Figure value={record.draws} label={tr('drawn')} />}
        <Figure value={rounds > 0 ? `+${rounds}` : rounds} label={tr('round difference')} />
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 block-title">{tr('Maps played')}</h2>
          <ul className="divide-y divide-line text-sm text-body">
            {mapsOf(report.results).map((map) => (
              <li key={map.mapName} className="flex items-center gap-3 px-4 py-2">
                <MapPhoto mapName={map.mapName} className="h-9 w-16 rounded" />
                <span className="min-w-0 flex-1 font-medium text-ink">{formatMapName(map.mapName)}</span>
                <span className="tabular-nums">
                  {tr('{wins} of {matches} won', { wins: map.wins, matches: map.matches })}
                </span>
                <span className="w-24 text-right text-xs tabular-nums text-muted">
                  {tr('{roundsWon} - {roundsLost} rounds', { roundsWon: map.roundsWon, roundsLost: map.roundsLost })}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 className="border-b border-line px-4 py-3 block-title">{tr('Results')}</h2>
          <ul className="max-h-96 divide-y divide-line overflow-y-auto text-sm">
            {report.results.map((match) => (
              <li key={match.demoId}>
                <Link to={`/demos/${match.demoId}`} className="flex items-center gap-3 px-4 py-2 text-body hover:bg-sunken">
                  <span className={`w-14 shrink-0 rounded px-2 py-0.5 text-center text-xs font-medium ${resultOf(match).style}`}>{resultOf(match).label}</span>
                  <span className="min-w-0 flex-1">
                    <span className="text-ink">{match.opponent || tr('Unnamed opponent')}</span>
                    <span className="block text-xs text-muted">
                      {formatMapName(match.mapName)}, {new Date(match.playedAt).toLocaleDateString(getLocale())}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums text-ink">
                    {match.ownScore} - {match.opponentScore}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}

/** The competitions of the team, and how each one goes. */
function SeasonsPage() {
  const { teamId = '' } = useParams<{ teamId: string }>()
  const { season: chosen, seasons, chooseSeason, reloadSeasons } = useTeamPage()
  const [searchParams, setSearchParams] = useSearchParams()
  const [team, setTeam] = useState<Team | null>(null)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const asked = seasons.find((item) => item.id === searchParams.get('season'))
  const season = asked ?? seasons.find((item) => item.id === chosen) ?? seasonAt(seasons, new Date()) ?? seasons[0]
  const seasonId = season?.id ?? ''

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load the seasons'))

  useEffect(() => {
    let cancelled = false
    fetchTeams().then(
      (teams) => !cancelled && setTeam(teams.find((item) => item.id === teamId) ?? null),
      (err: unknown) => !cancelled && fail(err),
    )
    return () => {
      cancelled = true
    }
  }, [teamId])

  const load = useCallback(async (): Promise<Loaded | null> => {
    if (!seasonId) {
      return null
    }
    const [report, progress, matches] = await Promise.all([
      fetchSeasonReport(teamId, seasonId),
      fetchProgress(teamId, '', matchQuery('', seasonId)),
      fetchMatches(),
    ])
    const coming = matches.filter((match) => match.seasonId === seasonId && new Date(match.scheduledAt).getTime() > Date.now())
    return { report, progress, coming: coming.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)) }
  }, [teamId, seasonId])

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

  if (!team) {
    return error ? <PageError message={error} /> : <PageLoading label={tr('Loading the seasons')} />
  }

  const manages = canManage(team.role)
  const current = loaded?.report.id === seasonId ? loaded : null
  const statistics = current ? sortStatistics(current.progress.statistics).slice(0, CURVES) : []

  async function handleSave(input: SeasonInput) {
    let id = seasonId
    if (editing === 'edit') {
      await updateSeason(teamId, seasonId, input)
    } else {
      id = (await createSeason(teamId, input)).id
    }
    await reloadSeasons()
    setSearchParams({ season: id }, { replace: true })
    if (id === seasonId) {
      setLoaded(await load())
    }
    setEditing(null)
  }

  async function handleDelete() {
    if (!window.confirm(`Delete ${seasonName(season)}? Its matches stay, outside of any season.`)) {
      return
    }
    try {
      await deleteSeason(teamId, seasonId)
      setSearchParams({}, { replace: true })
      await reloadSeasons()
    } catch (err) {
      fail(err)
    }
  }

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1>{tr('Seasons')}</h1>
            <p className="text-sm text-muted">{tr('File your matches by competition, then see any page of the team for one season only.')}</p>
          </div>
          {manages && seasons.length > 0 && editing === null && (
            <button type="button" onClick={() => setEditing('new')} className="btn">
              {tr('New season')}
            </button>
          )}
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}

        {manages && (editing !== null || seasons.length === 0) && (
          <section className="space-y-3 card p-4">
            <h2 className="block-title">{editing === 'edit' ? tr('Edit {season}', { season: seasonName(season) }) : seasons.length === 0 ? tr('Your first season') : tr('New season')}</h2>
            <SeasonForm
              key={editing === 'edit' ? seasonId : 'new'}
              initial={editing === 'edit' ? season : undefined}
              onSubmit={handleSave}
              onCancel={seasons.length > 0 ? () => setEditing(null) : undefined}
            />
          </section>
        )}
        {!manages && seasons.length === 0 && <p className="card p-4 text-sm text-body">{tr('No season yet. Your captain or coach creates them.')}</p>}

        {seasons.length > 1 && (
          <nav aria-label={tr('Seasons')} className="flex flex-wrap gap-2">
            {seasons.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === seasonId}
                onClick={() => setSearchParams({ season: item.id }, { replace: true })}
                className={`btn ${item.id === seasonId ? 'border-accent bg-accent-soft text-ink' : ''}`}
              >
                {seasonName(item)}
              </button>
            ))}
          </nav>
        )}

        {season && (
          <section className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold text-ink">{seasonName(season)}</h2>
              <p className="text-sm text-muted">
                {trCount(season.matches, '{startsOn} to {endsOn}, 1 demo with those of opponents', '{startsOn} to {endsOn}, {count} demos with those of opponents', { startsOn: formatDay(season.startsOn), endsOn: formatDay(season.endsOn) })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {chosen === seasonId ? (
                <button type="button" onClick={() => chooseSeason('')} className="btn">
                  {tr('Use every match again')}
                </button>
              ) : (
                <button type="button" onClick={() => chooseSeason(seasonId)} className="btn btn-primary">
                  {tr('Use on every team page')}
                </button>
              )}
              {manages && (
                <>
                  <button type="button" onClick={() => setEditing('edit')} className="btn">
                    {tr('Edit')}
                  </button>
                  <button type="button" onClick={() => void handleDelete()} className="btn btn-danger">
                    {tr('Delete')}
                  </button>
                </>
              )}
            </div>
          </section>
        )}
        {season && chosen === seasonId && (
          <p className="rounded-lg border border-accent bg-accent-soft px-4 py-2 text-sm text-ink">
            {tr('The pages of the team, and of its opponents, now only count this season.')}{' '}<Link to={`/teams/${teamId}`} className="underline">{tr('See your game')}</Link>
          </p>
        )}

        {season && !current && !error && <p className="text-sm text-muted">{tr('Loading the season')}</p>}

        {current && current.coming.length > 0 && (
          <section className="card">
            <h2 className="border-b border-line px-4 py-3 block-title">{tr('Next matches')}</h2>
            <ul className="divide-y divide-line text-sm text-body">
              {current.coming.map((match) => (
                <li key={match.id} className="flex flex-wrap justify-between gap-3 px-4 py-2">
                  <Link to={`/teams/${match.teamId}/matches/${match.id}`} className="text-ink underline">
                    {tr('Prepare {opponentName}', { opponentName: match.opponentName })}
                  </Link>
                  <span>
                    {match.format}, {new Date(match.scheduledAt).toLocaleString(getLocale())}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {current && current.report.results.length === 0 && (
          <p className="card p-4 text-sm text-body">
            {tr('No match of your team in this season yet. Choose the season when you send a demo, or with Edit next to its date on the')}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>
            .
          </p>
        )}
        {current && current.report.results.length > 0 && <Results report={current.report} />}

        {statistics.length > 0 && (
          <section className="card">
            <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div>
                <h2 className="block-title">{tr('Progress over the season')}</h2>
                <p className="text-xs text-muted">
                  {tr('What changed comes first.')}{' '}
                  <Link to={`/teams/${teamId}/training`} onClick={() => chooseSeason(seasonId)} className="underline">
                    {tr('Every curve of the season')}
                  </Link>
                </p>
              </div>
              <ProgressLegend />
            </header>
            <ul className="grid gap-x-6 gap-y-5 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
              {statistics.map((statistic) => {
                const label = statisticLabel(statistic.id, false)
                const trend = statistic.official.now !== null ? statistic.official : statistic.practice
                return (
                  <li key={statistic.id} className="space-y-1">
                    <h3 className="text-sm font-medium text-ink">
                      {label} {!statistic.higherIsBetter && <span className="text-xs font-normal text-muted">{tr('(lower is better)')}</span>}
                    </h3>
                    <ProgressChart statistic={statistic} label={label} />
                    <p className="text-xs text-body">{describeTrend(trend, statistic.unit)}</p>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}

const ProtectedSeasonsPage = withAuth(SeasonsPage)

export default ProtectedSeasonsPage
