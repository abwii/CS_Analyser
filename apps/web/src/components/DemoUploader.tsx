import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fetchDemoUploads, uploadDemo } from '../api/demos'
import { isAdmin } from '../lib/auth'
import { guessMatchDate } from '../lib/matchDate'
import { MATCH_TYPE_LABELS, MATCH_TYPES } from '../lib/matchTypes'
import type { DemoUpload, MatchType, Team } from '../types'

interface OutgoingFile {
  id: number
  file: File
  teamId: string
  matchType: MatchType
  state: 'waiting' | 'sending' | 'failed'
  error?: string
}

const OUTGOING_LABELS: Record<OutgoingFile['state'], string> = {
  waiting: 'Waiting to be sent',
  sending: 'Sending',
  failed: 'Not sent',
}

const UPLOAD_LABELS: Record<DemoUpload['status'], string> = {
  queued: 'Waiting for processing',
  processing: 'Processing',
  processed: 'Processed',
  duplicate: 'Already there, not added again',
  failed: 'Failed',
}

let nextId = 0

interface DemoUploaderProps {
  /** Teams that demos can be added to. */
  teams: Team[]
  /** Changes when the server reports progress on an upload. */
  refreshKey: number
  onShowDemo: (demoId: string) => void
}

/** Sends demos one after the other, then follows each until it is processed. */
export function DemoUploader({ teams, refreshKey, onShowDemo }: DemoUploaderProps) {
  const [matchType, setMatchType] = useState<MatchType>('official')
  const [chosenTeamId, setChosenTeamId] = useState<string | null>(null)
  const [outgoing, setOutgoing] = useState<OutgoingFile[]>([])
  const [uploads, setUploads] = useState<DemoUpload[]>([])
  const [error, setError] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [sentCount, setSentCount] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    fetchDemoUploads()
      .then((data) => {
        if (!cancelled) {
          setUploads(data)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load uploads')
        }
      })
    return () => {
      cancelled = true
    }
  }, [refreshKey, sentCount])

  // Demos weigh hundreds of megabytes: one at a time, so that the first ones
  // are processed while the others are still being sent.
  const sending = outgoing.some((item) => item.state === 'sending')
  const next = sending ? undefined : outgoing.find((item) => item.state === 'waiting')
  useEffect(() => {
    if (!next) {
      return
    }
    const update = (changes: Partial<OutgoingFile>) =>
      setOutgoing((items) => items.map((item) => (item.id === next.id ? { ...item, ...changes } : item)))
    update({ state: 'sending' })
    uploadDemo(next.file, guessMatchDate(next.file), next.matchType, next.teamId)
      .then(() => {
        setOutgoing((items) => items.filter((item) => item.id !== next.id))
        setSentCount((count) => count + 1)
      })
      .catch((err: unknown) => update({ state: 'failed', error: err instanceof Error ? err.message : 'upload failed' }))
  }, [next])

  // Leaving the page would lose the files not sent yet.
  const pending = outgoing.some((item) => item.state !== 'failed')
  useEffect(() => {
    if (!pending) {
      return
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pending])

  // Other pages link here with the team that needs demos.
  const [searchParams] = useSearchParams()
  const linkedTeam = teams.find((team) => team.id === searchParams.get('team'))
  const teamId = chosenTeamId ?? linkedTeam?.id ?? teams[0]?.id ?? ''

  function addFiles(files: FileList | null) {
    const added = Array.from(files ?? []).map((file) => ({ id: nextId++, file, teamId, matchType, state: 'waiting' as const }))
    setOutgoing((items) => [...items.filter((item) => item.state !== 'failed'), ...added])
  }

  if (teams.length === 0 && !isAdmin()) {
    return null
  }

  return (
    <section className="space-y-3">
      <label className="mr-4 text-sm text-body">
        For
        <select
          value={teamId}
          onChange={(event) => setChosenTeamId(event.target.value)}
          className="ml-2 field"
        >
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
          {isAdmin() && <option value="">Administrators only</option>}
        </select>
      </label>

      <label className="text-sm text-body">
        These demos are
        <select
          value={matchType}
          onChange={(event) => setMatchType(event.target.value as MatchType)}
          className="ml-2 field"
        >
          {MATCH_TYPES.map((type) => (
            <option key={type} value={type}>
              {MATCH_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>

      <div
        onDrop={(event) => {
          event.preventDefault()
          setDragActive(false)
          addFiles(event.dataTransfer.files)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          setDragActive(true)
        }}
        onDragLeave={() => setDragActive(false)}
        className={`flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-4 py-8 text-center ${
          dragActive ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface'
        }`}
      >
        <p className="font-display text-xl font-semibold text-ink">Drop your demos here</p>
        <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-primary">
          Choose files
        </button>
        <p className="text-xs text-muted">.dem, .zst, .zip or .7z, several at once</p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".dem,.zst,.zip,.7z"
          className="hidden"
          onChange={(event) => {
            addFiles(event.target.files)
            // Lets the same file be chosen again after a failure.
            event.target.value = ''
          }}
        />
      </div>

      {error && <p className="text-sm text-bad">{error}</p>}

      {(outgoing.length > 0 || uploads.length > 0) && (
        <details open={pending || uploads.some((upload) => upload.status !== 'processed')} className="card">
          <summary className="cursor-pointer px-4 py-3 block-title">Last files sent</summary>
          <ul className="border-t border-line text-sm">
            {outgoing.map((item) => (
              <li key={item.id} className="flex justify-between gap-4 border-b border-line px-4 py-2 last:border-0">
                <span className="break-all text-ink">{item.file.name}</span>
                <span className={`text-right ${item.state === 'failed' ? 'text-bad' : 'text-muted'}`}>
                  {OUTGOING_LABELS[item.state]}
                  {item.error && `: ${item.error}`}
                </span>
              </li>
            ))}
            {uploads.map((upload) => (
              <li key={upload.id} className="flex justify-between gap-4 border-b border-line px-4 py-2 last:border-0">
                <span className="break-all text-ink">{upload.fileName}</span>
                <span className={`text-right ${upload.status === 'failed' ? 'text-bad' : 'text-muted'}`}>
                  {UPLOAD_LABELS[upload.status]}
                  {upload.error && (upload.status === 'queued' ? `, last attempt failed: ${upload.error}` : `: ${upload.error}`)}
                  {upload.status === 'duplicate' && upload.demoId && (
                    <button type="button" onClick={() => onShowDemo(upload.demoId as string)} className="ml-2 underline">
                      Show the demo
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
