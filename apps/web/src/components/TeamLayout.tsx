import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useParams } from 'react-router-dom'
import { fetchTeams } from '../api/teams'
import { getSessionToken } from '../lib/auth'
import { teamTabs } from '../lib/teamTabs'
import type { Team } from '../types'

/** Name of the team and the way between its pages, above each of them. */
export function TeamLayout() {
  const { teamId = '' } = useParams<{ teamId: string }>()
  const { pathname } = useLocation()
  const signedIn = getSessionToken() !== null
  const [teams, setTeams] = useState<Team[]>([])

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
          </div>
        </div>
      )}
      <Outlet />
    </>
  )
}
