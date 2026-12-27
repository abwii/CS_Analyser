import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteDemo, fetchDemos, reprocessDemo, subscribeToDemoEvents, uploadDemo } from '../api/demos'
import { fetchTeams } from '../api/teams'
import { DemoTeamsCell } from '../components/DemoTeamsCell'
import { withAuth } from '../hoc/withAuth'
import type { Demo, DemoProcessedEvent, Team } from '../types'

const PAGE_SIZE = 20

interface PendingUpload {
  fileName: string
  bucket: string
  key: string
}

interface DemoGroup {
  mapName: string
  demos: Demo[]
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString()
}

function groupByMap(demos: Demo[]): DemoGroup[] {
  const groups = new Map<string, Demo[]>()
  for (const demo of demos) {
    const key = demo.mapName || 'Unknown map'
    const bucket = groups.get(key)
    if (bucket) {
      bucket.push(demo)
    } else {
      groups.set(key, [demo])
    }
  }

  const result: DemoGroup[] = Array.from(groups.entries()).map(([mapName, mapDemos]) => ({
    mapName,
    demos: [...mapDemos].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }))

  result.sort((a, b) => b.demos[0].createdAt.localeCompare(a.demos[0].createdAt))
  return result
}

function DemosPage() {
  const [demos, setDemos] = useState<Demo[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [dragActive, setDragActive] = useState(false)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pendingUploadRef = useRef<PendingUpload | null>(null)

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const loadDemos = useCallback(() => {
    return fetchDemos(page, PAGE_SIZE)
      .then((data) => {
        setDemos(data.demos)
        setTotal(data.total)
        setError(null)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'failed to load demos')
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
      .then(setTeams)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to load teams'))
  }, [])

  // Subscribed once, independent of the current page: a demo finishing
  // processing should refresh whatever page is on screen, in real time,
  // instead of the frontend polling /demos on a fixed interval.
  useEffect(() => {
    function handleEvent(event: DemoProcessedEvent) {
      const pending = pendingUploadRef.current
      if (pending && pending.bucket === event.bucket && pending.key === event.key) {
        setUploadStatus(`${pending.fileName} processed (${event.mapName || 'unknown map'})`)
        pendingUploadRef.current = null
      }
      void loadDemosRef.current()
    }

    return subscribeToDemoEvents(handleEvent)
  }, [])

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) {
      return
    }
    const file = files[0]
    setUploadStatus(`Uploading ${file.name}`)
    try {
      const result = await uploadDemo(file)
      pendingUploadRef.current = { fileName: file.name, bucket: result.bucket, key: result.key }
      setUploadStatus(`${file.name} uploaded, waiting for processing`)
      setPage(1)
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'upload failed')
    }
  }

  async function handleReprocess(demo: Demo) {
    try {
      await reprocessDemo(demo.id)
      setUploadStatus('Demo queued, its stats will update once processed')
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'failed to reprocess demo')
    }
  }

  async function handleDelete(demo: Demo) {
    if (!window.confirm('Delete this demo, its stats and its file? This cannot be undone.')) {
      return
    }
    try {
      await deleteDemo(demo.id)
      setUploadStatus('Demo deleted')
      if (demos.length === 1 && page > 1) {
        setPage(page - 1)
      } else {
        await loadDemos()
      }
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'failed to delete demo')
    }
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
    void handleFiles(event.dataTransfer.files)
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(true)
  }

  function handleDragLeave() {
    setDragActive(false)
  }

  const groups = groupByMap(demos)

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <h1 className="text-xl font-semibold text-slate-900">Demos</h1>
          <p className="text-sm text-slate-500">Upload demo files and browse processed matches</p>
        </header>

        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-10 text-center transition-colors ${
            dragActive ? 'border-slate-500 bg-slate-100' : 'border-slate-300 bg-white'
          }`}
        >
          <p className="text-sm font-medium text-slate-700">Drag and drop a demo file here</p>
          <p className="mt-1 text-xs text-slate-400">or click to browse (.dem, .zst, .zip, .7z)</p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".dem,.zst,.zip,.7z"
            className="hidden"
            onChange={(event) => void handleFiles(event.target.files)}
          />
        </div>

        {uploadStatus && <p className="text-sm text-slate-600">{uploadStatus}</p>}

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Processed demos</h2>
            <button
              type="button"
              onClick={() => void loadDemos()}
              className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700"
            >
              Refresh
            </button>
          </div>

          {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}

          {!error && loading && <p className="px-4 py-3 text-sm text-slate-400">Loading demos</p>}

          {!error && !loading && demos.length === 0 && (
            <p className="px-4 py-3 text-sm text-slate-400">No processed demos yet</p>
          )}

          {!error &&
            groups.map((group) => (
              <div key={group.mapName} className="border-b border-slate-100 last:border-0">
                <div className="bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700">
                  {group.mapName} ({group.demos.length})
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-100 text-slate-500">
                    <tr>
                      <th className="px-4 py-2 font-medium">Date</th>
                      <th className="px-4 py-2 font-medium">Teams (T vs CT)</th>
                      <th className="px-4 py-2 font-medium">Score (T - CT)</th>
                      <th className="px-4 py-2 font-medium">Winner</th>
                      <th className="px-4 py-2 font-medium">Players</th>
                      <th className="px-4 py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.demos.map((demo) => (
                      <tr key={demo.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-2 text-slate-600">{formatDate(demo.createdAt)}</td>
                        <td className="px-4 py-2 text-slate-600">
                          <DemoTeamsCell demo={demo} teams={teams} onSaved={() => void loadDemos()} />
                        </td>
                        <td className="px-4 py-2 text-slate-600">
                          {demo.teamTScore} - {demo.teamCtScore}
                        </td>
                        <td className="px-4 py-2 text-slate-600">{demo.winner || 'Unknown'}</td>
                        <td className="px-4 py-2 text-slate-600">{demo.playerCount}</td>
                        <td className="space-x-2 whitespace-nowrap px-4 py-2 text-xs">
                          <button type="button" onClick={() => void handleReprocess(demo)} className="text-slate-600 underline">
                            Reprocess
                          </button>
                          <button type="button" onClick={() => void handleDelete(demo)} className="text-red-600 underline">
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {!error && !loading && demos.length > 0 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
              <span className="text-sm text-slate-500">
                Page {page} of {totalPages} ({total} demos)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700 disabled:opacity-40"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => current - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700 disabled:opacity-40"
                  disabled={page >= totalPages}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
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
