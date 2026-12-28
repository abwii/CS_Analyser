import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { fetchNotes } from '../api/review'
import { NoteStatus } from '../components/NoteStatus'
import { withAuth } from '../hoc/withAuth'
import { getSteamId } from '../lib/auth'
import { replayPath } from '../lib/replay'
import { notesFor, playersToReview, STATUS_LABELS } from '../lib/review'
import { formatClock, formatMapName } from '../lib/rounds'
import type { ReviewNote, ReviewStatus } from '../types'

const EVERYONE = 'all'

function ReviewPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [notes, setNotes] = useState<ReviewNote[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    fetchNotes().then(setNotes, (err: unknown) => setError(err instanceof Error ? err.message : 'failed to load the notes'))
  }, [])
  useEffect(load, [load])

  const steamId = getSteamId() ?? ''
  const players = playersToReview(notes ?? [])
  // Players land on their own list, the others on everything.
  const chosen = searchParams.get('player') ?? (players.some((player) => player.id === steamId) ? steamId : EVERYONE)
  const shown = notesFor(notes ?? [], chosen === EVERYONE ? '' : chosen)

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Review</h1>
            <p className="text-sm text-slate-500">What each player has to look at again. A note opens the replay at the right moment.</p>
          </div>
          {players.length > 0 && (
            <label className="text-sm text-slate-600">
              List of{' '}
              <select
                value={chosen}
                onChange={(event) => setSearchParams({ player: event.target.value }, { replace: true })}
                className="rounded border border-slate-300 px-2 py-1 text-slate-900"
              >
                <option value={EVERYONE}>everyone</option>
                {players.map((player) => (
                  <option key={player.id} value={player.id}>
                    {player.name} ({player.open} to review)
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {!error && !notes && <p className="text-sm text-slate-400">Loading notes</p>}
        {notes && shown.length === 0 && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            Nothing to review. Watch a round from the{' '}
            <Link to="/demos" className="underline">
              demos page
            </Link>
            , pause on what matters and leave a note there.
          </p>
        )}

        {(Object.keys(STATUS_LABELS) as ReviewStatus[]).map((status) => {
          const group = shown.filter((note) => note.status === status)
          return (
            group.length > 0 && (
              <section key={status} className="rounded-lg border border-slate-200 bg-white text-sm">
                <h2 className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {STATUS_LABELS[status]} ({group.length})
                </h2>
                <ul className="divide-y divide-slate-100">
                  {group.map((note) => (
                    <li key={note.id} className="space-y-1 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <Link to={replayPath(note.demoId, note.round, note.seconds)} className="font-medium text-slate-900 underline">
                          {formatMapName(note.mapName)}, round {note.round} at {formatClock(note.seconds)}
                        </Link>
                        <span className="mr-auto text-xs text-slate-500">
                          {note.playerName || 'Whole team'}, match of {new Date(note.playedAt).toLocaleDateString()}
                          {note.authorName && `, by ${note.authorName}`}
                        </span>
                        <NoteStatus note={note} onChange={load} />
                      </div>
                      <p className="whitespace-pre-line text-slate-700">{note.text}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )
          )
        })}
      </div>
    </div>
  )
}

const ProtectedReviewPage = withAuth(ReviewPage)

export default ProtectedReviewPage
