import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { deleteDemo, fetchDemoPage, fetchDemos, reprocessDemo, subscribeToDemoEvents } from '../api/demos'
import { fetchSeasons } from '../api/seasons'
import { fetchTeams } from '../api/teams'
import { DemoDetailsCell } from '../components/DemoDetailsCell'
import { DemoTeamsCell } from '../components/DemoTeamsCell'
import { DemoUploader } from '../components/DemoUploader'
import { ownTeam } from '../lib/firstSteps'
import { canManage } from '../lib/teamRoles'
import { FolderSenderPanel } from '../components/FolderSenderPanel'
import { withAuth } from '../hoc/withAuth'
import { MapPhoto } from '../components/MapPhoto'
import { formatMapName } from '../lib/rounds'
import type { Demo, Season, Team } from '../types'
import { tr } from '../lib/i18n'

const PAGE_SIZE = 20

interface DemoGroup {
  mapName: string
  demos: Demo[]
}

function groupByMap(demos: Demo[]): DemoGroup[] {
  const groups = new Map<string, Demo[]>()
  for (const demo of demos) {
    const key = demo.mapName || tr('Unknown map')
    const bucket = groups.get(key)
    if (bucket) {
      bucket.push(demo)
    } else {
      groups.set(key, [demo])
    }
  }

  const result: DemoGroup[] = Array.from(groups.entries()).map(([mapName, mapDemos]) => ({
    mapName,
    demos: [...mapDemos].sort((a, b) => b.playedAt.localeCompare(a.playedAt)),
  }))

  result.sort((a, b) => b.demos[0].playedAt.localeCompare(a.demos[0].playedAt))
  return result
}

function DemosPage() {
  const [demos, setDemos] = useState<Demo[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [seasons, setSeasons] = useState<Season[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const [eventCount, setEventCount] = useState(0)
  const [shownDemoId, setShownDemoId] = useState<string | null>(null)

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const loadDemos = useCallback(() => {
    return fetchDemos(page, PAGE_SIZE)
      .then((data) => {
        setDemos(data.demos)
        setTotal(data.total)
        setError(null)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : tr('failed to load demos'))
      })
  }, [page])

  const loadDemosRef = useRef(loadDemos)
  loadDemosRef.current = loadDemos

  useEffect(() => {
    setLoading(true)
    loadDemos().finally(() => setLoading(false))
  }, [loadDemos])

  useEffect(() => {
    fetchTeams()
      .then(async (all) => {
        setTeams(all)
        const managed = all.filter((team) => !team.ownerTeamId && canManage(team.role))
        setSeasons((await Promise.all(managed.map((team) => fetchSeasons(team.id)))).flat())
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load teams')))
  }, [])

  // Subscribed once, independent of the current page: a demo finishing
  // processing should refresh whatever page is on screen, in real time,
  // instead of the frontend polling /demos on a fixed interval.
  useEffect(() => {
    return subscribeToDemoEvents(() => {
      setEventCount((count) => count + 1)
      void loadDemosRef.current()
    })
  }, [])

  async function handleReprocess(demo: Demo) {
    try {
      await reprocessDemo(demo.id)
      setNotice(tr('Demo queued, its stats will update once processed'))
      setEventCount((count) => count + 1)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : tr('failed to reprocess demo'))
    }
  }

  async function handleDelete(demo: Demo) {
    if (!window.confirm(tr('Delete this demo and its stats? This cannot be undone. Other teams that use it keep it.'))) {
      return
    }
    try {
      await deleteDemo(demo.id)
      setNotice(tr('Demo deleted'))
      if (demos.length === 1 && page > 1) {
        setPage(page - 1)
      } else {
        await loadDemos()
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : tr('failed to delete demo'))
    }
  }

  async function showDemo(demoId: string) {
    try {
      setPage(await fetchDemoPage(demoId, PAGE_SIZE))
      setShownDemoId(demoId)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : tr('failed to find the demo'))
    }
  }

  const groups = groupByMap(demos)
  const managedTeams = teams.filter((team) => !team.ownerTeamId && canManage(team.role))

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header>
          <h1>{tr('Demos')}</h1>
          <p className="text-sm text-muted">{tr('Upload demo files and browse processed matches')}</p>
        </header>

        <DemoUploader teams={managedTeams} seasons={seasons} refreshKey={eventCount} onShowDemo={(demoId) => void showDemo(demoId)} />

        {managedTeams.length > 0 && <FolderSenderPanel teams={managedTeams} />}

        {notice && <p className="text-sm text-body">{notice}</p>}

        <div className="card">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="block-title">{tr('Processed demos')}</h2>
            <button
              type="button"
              onClick={() => void loadDemos()}
              className="btn btn-sm"
            >
              {tr('Refresh')}
            </button>
          </div>

          {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}

          {!error && loading && <p className="px-4 py-3 text-sm text-muted">{tr('Loading demos')}</p>}

          {!error && !loading && demos.length === 0 && (
            <p className="px-4 py-3 text-sm text-body">
              {ownTeam(teams) ? (
                managedTeams.length > 0 ? (
                  tr('No demo yet. Send one above: download it from the match page of your competition or FACEIT, or in the game from Watch, Your Matches.')
                ) : (
                  tr('No demo yet. Your captain or coach sends them.')
                )
              ) : (
                <>
                  {tr('Demos belong to a team, and you are not in one yet.')}{' '}
                  <Link to="/teams" className="underline">
                    {tr('See how to get one')}
                  </Link>
                  .
                </>
              )}
            </p>
          )}

          {!error &&
            groups.map((group) => (
              <div key={group.mapName} className="overflow-x-auto border-b border-line last:border-0">
                <div className="sticky left-0 flex items-center gap-3 bg-sunken px-4 py-2 text-sm font-medium text-body">
                  <MapPhoto mapName={group.mapName} className="h-8 w-14 rounded" />
                  {formatMapName(group.mapName)} ({group.demos.length})
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">{tr('Date')}</th>
                      <th className="px-4 py-2 font-medium">{tr('Teams (T vs CT)')}</th>
                      <th className="px-4 py-2 font-medium">{tr('Score (T - CT)')}</th>
                      <th className="px-4 py-2 font-medium">{tr('Winner')}</th>
                      <th className="px-4 py-2 font-medium">{tr('Players')}</th>
                      <th className="px-4 py-2 font-medium">{tr('Actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.demos.map((demo) => (
                      <tr
                        key={demo.id}
                        ref={demo.id === shownDemoId ? (row) => row?.scrollIntoView({ block: 'center' }) : undefined}
                        className={`border-b border-line last:border-0 ${demo.id === shownDemoId ? 'bg-warn-soft' : ''}`}
                      >
                        <td className="px-4 py-2 text-body">
                          <DemoDetailsCell demo={demo} teams={managedTeams} seasons={seasons} onSaved={() => void loadDemos()} />
                        </td>
                        <td className="px-4 py-2 text-body">
                          <DemoTeamsCell demo={demo} teams={teams.filter((team) => canManage(team.role))} onSaved={() => void loadDemos()} />
                        </td>
                        <td className="px-4 py-2 text-body">
                          {demo.teamTScore} - {demo.teamCtScore}
                        </td>
                        <td className="px-4 py-2 text-body">{demo.winner || tr('Unknown')}</td>
                        <td className="px-4 py-2 text-body">{demo.playerCount}</td>
                        <td className="space-x-2 whitespace-nowrap px-4 py-2 text-xs">
                          <Link to={`/demos/${demo.id}`} className="text-ink underline">
                            {tr('Summary')}
                          </Link>
                          <Link to={`/demos/${demo.id}/replay`} className="text-ink underline">
                            {tr('Watch')}
                          </Link>
                          {demo.canManage && (
                            <>
                              {!demo.fileDeletedAt && (
                                <button type="button" onClick={() => void handleReprocess(demo)} className="text-body underline">
                                  {tr('Reprocess')}
                                </button>
                              )}
                              <button type="button" onClick={() => void handleDelete(demo)} className="text-bad underline">
                                {tr('Delete')}
                              </button>
                            </>
                          )}
                          {demo.canManage && demo.fileDeletedAt && (
                            <p className="mt-1 text-muted">{tr('Original file removed. Send it again to reprocess.')}</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {!error && !loading && demos.length > 0 && (
            <div className="flex items-center justify-between border-t border-line px-4 py-3">
              <span className="text-sm text-muted">
                {tr('Page {page} of {totalPages} ({total} demos)', { page, totalPages, total })}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => current - 1)}
                >
                  {tr('Previous')}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={page >= totalPages}
                  onClick={() => setPage((current) => current + 1)}
                >
                  {tr('Next')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const ProtectedDemosPage = withAuth(DemosPage)

export default ProtectedDemosPage
