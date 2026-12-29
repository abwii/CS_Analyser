import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fetchDemoUploads } from '../api/demos'
import { sendDemo } from '../api/uploads'
import { isAdmin } from '../lib/auth'
import { guessMatchDate } from '../lib/matchDate'
import { MATCH_TYPE_LABELS, MATCH_TYPES } from '../lib/matchTypes'
import { seasonAt, seasonName } from '../lib/seasons'
import { describeProgress } from '../lib/sending'
import type { SendProgress } from '../lib/sending'
import type { DemoUpload, MatchType, Season, Team } from '../types'
import { tr, trServer } from '../lib/i18n'

interface OutgoingFile {
  id: number
  file: File
  teamId: string
  matchType: MatchType
  seasonId: string
  state: 'waiting' | 'sending' | 'failed'
  error?: string
  progress?: SendProgress
}

const OUTGOING_LABELS: Record<OutgoingFile['state'], string> = {
  waiting: tr('Waiting to be sent'),
  sending: tr('Sending'),
  failed: tr('Not sent'),
}

const UPLOAD_LABELS: Record<DemoUpload['status'], string> = {
  queued: tr('Waiting for processing'),
  processing: tr('Processing'),
  processed: tr('Processed'),
  duplicate: tr('Already there, not added again'),
  failed: tr('Failed'),
}

/** Each official goes in the season it was played in. */
const BY_DATE = 'by-date'

let nextId = 0

interface DemoUploaderProps {
  /** Teams that demos can be added to. */
  teams: Team[]
  /** Seasons of these teams. */
  seasons: Season[]
  /** Changes when the server reports progress on an upload. */
  refreshKey: number
  onShowDemo: (demoId: string) => void
}

/** Sends demos one after the other, then follows each until it is processed. */
export function DemoUploader({ teams, seasons, refreshKey, onShowDemo }: DemoUploaderProps) {
  const [matchType, setMatchType] = useState<MatchType>('official')
  const [chosenTeamId, setChosenTeamId] = useState<string | null>(null)
  const [chosenSeason, setChosenSeason] = useState(BY_DATE)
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
          setError(err instanceof Error ? err.message : tr('failed to load uploads'))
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
    const details = { playedAt: guessMatchDate(next.file).toISOString(), matchType: next.matchType, teamId: next.teamId, seasonId: next.seasonId }
    sendDemo(next.file, details, (progress) => update({ progress }))
      .then(() => {
        setOutgoing((items) => items.filter((item) => item.id !== next.id))
        setSentCount((count) => count + 1)
      })
      .catch((err: unknown) => update({ state: 'failed', error: err instanceof Error ? err.message : tr('upload failed') }))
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

  const ownSeasons = seasons.filter((season) => season.teamId === teamId)
  const season = chosenSeason === BY_DATE || ownSeasons.some((item) => item.id === chosenSeason) ? chosenSeason : ''

  function seasonOf(file: File): string {
    if (season !== BY_DATE) {
      return season
    }
    return (matchType === 'official' && seasonAt(ownSeasons, guessMatchDate(file))?.id) || ''
  }

  function addFiles(files: FileList | null) {
    const added = Array.from(files ?? []).map((file) => ({ id: nextId++, file, teamId, matchType, seasonId: seasonOf(file), state: 'waiting' as const }))
    setOutgoing((items) => [...items.filter((item) => item.state !== 'failed'), ...added])
  }

  if (teams.length === 0 && !isAdmin()) {
    return null
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <label className="text-sm text-body">
          {tr('For')}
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
            {isAdmin() && <option value="">{tr('Administrators only')}</option>}
          </select>
        </label>

        <label className="text-sm text-body">
          {tr('These demos are')}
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

        {ownSeasons.length > 0 && (
          <label className="text-sm text-body">
            {tr('Season')}
            <select value={season} onChange={(event) => setChosenSeason(event.target.value)} className="ml-2 field">
              <option value={BY_DATE}>{tr('By date, for officials')}</option>
              <option value="">{tr('None')}</option>
              {ownSeasons.map((item) => (
                <option key={item.id} value={item.id}>
                  {seasonName(item)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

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
        <p className="font-display text-xl font-semibold text-ink">{tr('Drop your demos here')}</p>
        <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-primary">
          {tr('Choose files')}
        </button>
        <p className="text-xs text-muted">{tr('.dem, .zst, .gz, .zip or .7z, several at once. A cut connection is not a problem: the sending goes on by itself.')}</p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".dem,.zst,.gz,.zip,.7z"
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
          <summary className="cursor-pointer px-4 py-3 block-title">{tr('Last files sent')}</summary>
          <ul className="border-t border-line text-sm">
            {outgoing.map((item) => (
              <li key={item.id} className="space-y-1 border-b border-line px-4 py-2 last:border-0">
                <div className="flex justify-between gap-4">
                  <span className="break-all text-ink">{item.file.name}</span>
                  <span className={`text-right ${item.state === 'failed' ? 'text-bad' : 'text-muted'}`}>
                    {OUTGOING_LABELS[item.state]}
                    {item.error && `: ${trServer(item.error)}`}
                  </span>
                </div>
                {item.state === 'sending' && item.progress && (
                  <>
                    <div
                      role="progressbar"
                      aria-label={tr('Sending {name}', { name: item.file.name })}
                      aria-valuenow={Math.floor((100 * item.progress.done) / item.file.size)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 overflow-hidden rounded-full bg-sunken"
                    >
                      <div
                        className={`h-full rounded-full ${item.progress.waiting ? 'bg-warn' : 'bg-accent'}`}
                        style={{ width: `${(100 * item.progress.done) / item.file.size}%` }}
                      />
                    </div>
                    <p className={`text-xs tabular-nums ${item.progress.waiting ? 'text-warn' : 'text-muted'}`}>{describeProgress(item.progress, item.file.size)}</p>
                  </>
                )}
                {item.state === 'failed' && <p className="text-xs text-muted">{tr('Choose the same file again to go on from where it stopped.')}</p>}
              </li>
            ))}
            {uploads.map((upload) => (
              <li key={upload.id} className="flex justify-between gap-4 border-b border-line px-4 py-2 last:border-0">
                <span className="break-all text-ink">{upload.fileName}</span>
                <span className={`text-right ${upload.status === 'failed' ? 'text-bad' : 'text-muted'}`}>
                  {UPLOAD_LABELS[upload.status]}
                  {upload.error && (upload.status === 'queued' ? tr(', last attempt failed: {error}', { error: upload.error }) : `: ${upload.error}`)}
                  {upload.status === 'duplicate' && upload.demoId && (
                    <button type="button" onClick={() => onShowDemo(upload.demoId as string)} className="ml-2 underline">
                      {tr('Show the demo')}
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
