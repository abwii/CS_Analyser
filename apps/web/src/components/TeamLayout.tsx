import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useParams } from 'react-router-dom'
import { fetchSeasons } from '../api/seasons'
import { fetchTeams } from '../api/teams'
import { getSessionToken } from '../lib/auth'
import { PERIODS } from '../lib/matchFilter'
import type { TeamPageContext } from '../lib/matchFilter'
import { seasonName } from '../lib/seasons'
import { teamTabs } from '../lib/teamTabs'
import type { Season, Team } from '../types'
import { tr } from '../lib/i18n'

const SEASON_KEY = 'cs_analyser_season'
const PERIOD_KEY = 'cs_analyser_period'

/** Pages that show what people wrote, whenever the matches were. */
const WITHOUT_FILTER = /\/(strats|seasons)(\/|$)/

const CHOSEN = 'field field-sm border-accent bg-accent-soft font-medium text-ink'

/** Name of the team, the way between its pages and the matches they are about, above each of them. */
export function TeamLayout() {
  const { teamId = '' } = useParams<{ teamId: string }>()
  const { pathname } = useLocation()
  const signedIn = getSessionToken() !== null
  const [teams, setTeams] = useState<Team[]>([])
  const [loaded, setLoaded] = useState<{ teamId: string; seasons: Season[] } | null>(null)
  const [chosen, setChosen] = useState(() => sessionStorage.getItem(SEASON_KEY) ?? '')

  useEffect(() => {
    if (!signedIn) {
      return
    }
    let cancelled = false
    // The page below says it when the API cannot be reached.
    fetchTeams().then(
      (all) => !cancelled && setTeams(all),
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [signedIn, teamId])

  const reloadSeasons = useCallback(
    () =>
      fetchSeasons(teamId).then(
        (seasons) => setLoaded({ teamId, seasons }),
        () => setLoaded({ teamId, seasons: [] }),
      ),
    [teamId],
  )
  useEffect(() => {
    if (signedIn) {
      void reloadSeasons()
    }
  }, [signedIn, reloadSeasons])

  const [period, setPeriod] = useState(() => sessionStorage.getItem(PERIOD_KEY) ?? '')
  function choosePeriod(value: string) {
    sessionStorage.setItem(PERIOD_KEY, value)
    setPeriod(value)
  }

  function chooseSeason(id: string) {
    sessionStorage.setItem(SEASON_KEY, id)
    setChosen(id)
  }

  const seasons = loaded?.teamId === teamId ? loaded.seasons : null
  // The choice may come from another team, or its season be gone.
  const season = seasons?.some((item) => item.id === chosen) ? chosen : ''
  const context: TeamPageContext = { season, period, seasons: seasons ?? [], chooseSeason, reloadSeasons }

  const team = teams.find((item) => item.id === teamId)
  const owner = teams.find((item) => item.id === team?.ownerTeamId)

  return (
    <>
      {team && (
        <div className="border-b border-line bg-surface px-4 pt-2 sm:px-8 print:hidden">
          <div className="mx-auto flex max-w-6xl flex-wrap items-end gap-x-6 gap-y-1">
            <p className="pb-2 text-sm text-muted">
              {owner && (
                <>
                  <Link to={`/teams/${owner.id}`} className="hover:text-ink hover:underline">
                    {owner.name}
                  </Link>{' '}
                  {tr('against')}{' '}
                </>
              )}
              <strong className="font-semibold text-ink">{team.name}</strong>
            </p>
            <nav aria-label={tr('Pages of {name}', { name: team.name })} className="flex gap-5 overflow-x-auto text-sm [scrollbar-width:none]">
              {teamTabs(team, pathname).map((tab) => (
                <Link
                  key={tab.path}
                  to={tab.path}
                  aria-current={tab.active ? 'page' : undefined}
                  className={`border-b-2 pb-2 whitespace-nowrap ${tab.active ? 'border-accent font-medium text-ink' : 'border-transparent text-body hover:text-ink'}`}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
            {!WITHOUT_FILTER.test(pathname) && (
              <div className="flex flex-wrap items-center gap-2 pb-1.5 text-sm text-muted sm:ml-auto">
                <span>{tr('Counting')}</span>
                {seasons && seasons.length > 0 && (
                  <select aria-label={tr('Season')} value={season} onChange={(event) => chooseSeason(event.target.value)} className={season ? CHOSEN : 'field field-sm'}>
                    <option value="">{tr('Every season')}</option>
                    {seasons.map((item) => (
                      <option key={item.id} value={item.id}>
                        {seasonName(item)}
                      </option>
                    ))}
                  </select>
                )}
                <select aria-label={tr('Period')} value={period} onChange={(event) => choosePeriod(event.target.value)} className={period ? CHOSEN : 'field field-sm'}>
                  {PERIODS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Waits for the seasons only when one was chosen, so that the page asks for its numbers once. */}
      {(seasons || !chosen || !signedIn) && <Outlet context={context} />}
    </>
  )
}
