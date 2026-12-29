import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useParams } from 'react-router-dom'
import { fetchSeasons } from '../api/seasons'
import { fetchTeams } from '../api/teams'
import { getSessionToken } from '../lib/auth'
import type { TeamPageContext } from '../lib/matchFilter'
import { seasonName } from '../lib/seasons'
import { teamTabs } from '../lib/teamTabs'
import type { Season, Team } from '../types'

const SEASON_KEY = 'cs_analyser_season'

/** Pages that show what people wrote, whatever the season. */
const WITHOUT_SEASON = /\/(strats|seasons)(\/|$)/

/** Name of the team, the way between its pages and the season they are about, above each of them. */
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

  function chooseSeason(id: string) {
    sessionStorage.setItem(SEASON_KEY, id)
    setChosen(id)
  }

  const seasons = loaded?.teamId === teamId ? loaded.seasons : null
  // The choice may come from another team, or its season be gone.
  const season = seasons?.some((item) => item.id === chosen) ? chosen : ''
  const context: TeamPageContext = { season, seasons: seasons ?? [], chooseSeason, reloadSeasons }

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
                  against{' '}
                </>
              )}
              <strong className="font-semibold text-ink">{team.name}</strong>
            </p>
            <nav aria-label={`Pages of ${team.name}`} className="flex gap-5 overflow-x-auto text-sm [scrollbar-width:none]">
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
            {seasons && seasons.length > 0 && !WITHOUT_SEASON.test(pathname) && (
              <label className="flex items-center gap-2 pb-1.5 text-sm text-muted sm:ml-auto">
                Season
                <select
                  value={season}
                  onChange={(event) => chooseSeason(event.target.value)}
                  className={`field-sm ${season ? 'border-accent bg-accent-soft font-medium text-ink' : ''}`}
                >
                  <option value="">Every match</option>
                  {seasons.map((item) => (
                    <option key={item.id} value={item.id}>
                      {seasonName(item)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      )}
      {/* Waits for the seasons only when one was chosen, so that the page asks for its numbers once. */}
      {(seasons || !chosen || !signedIn) && <Outlet context={context} />}
    </>
  )
}
