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
import { getLocale, tr } from '../lib/i18n'

const EVERYONE = 'all'

function ReviewPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [notes, setNotes] = useState<ReviewNote[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    fetchNotes().then(setNotes, (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load the notes')))
  }, [])
  useEffect(load, [load])

  const steamId = getSteamId() ?? ''
  const players = playersToReview(notes ?? [])
  // Players land on their own list, the others on everything.
  const chosen = searchParams.get('player') ?? (players.some((player) => player.id === steamId) ? steamId : EVERYONE)
  const shown = notesFor(notes ?? [], chosen === EVERYONE ? '' : chosen)

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1>{tr('Review')}</h1>
            <p className="text-sm text-muted">{tr('What each player has to look at again. A note opens the replay at the right moment.')}</p>
          </div>
          {players.length > 0 && (
            <label className="text-sm text-body">
              {tr('List of')}{' '}
              <select
                value={chosen}
                onChange={(event) => setSearchParams({ player: event.target.value }, { replace: true })}
                className="field"
              >
                <option value={EVERYONE}>{tr('everyone')}</option>
                {players.map((player) => (
                  <option key={player.id} value={player.id}>
                    {tr('{name} ({open} to review)', { name: player.name, open: player.open })}
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}
        {!error && !notes && <p className="text-sm text-muted">{tr('Loading notes')}</p>}
        {notes && shown.length === 0 && (
          <p className="card p-4 text-sm text-body">
            {tr('Nothing to review. Watch a round from the')}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>
            {tr(', pause on what matters and leave a note there.')}
          </p>
        )}

        {(Object.keys(STATUS_LABELS) as ReviewStatus[]).map((status) => {
          const group = shown.filter((note) => note.status === status)
          return (
            group.length > 0 && (
              <section key={status} className="card text-sm">
                <h2 className="border-b border-line px-4 py-3 block-title">
                  {STATUS_LABELS[status]} ({group.length})
                </h2>
                <ul className="divide-y divide-line">
                  {group.map((note) => (
                    <li key={note.id} className="space-y-1 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <Link to={replayPath(note.demoId, note.round, note.seconds)} className="font-medium text-ink underline">
                          {tr('{map}, round {round} at {time}', { map: formatMapName(note.mapName), round: note.round, time: formatClock(note.seconds) })}
                        </Link>
                        <span className="mr-auto text-xs text-muted">
                          {tr('{playerName}, match of {date}{authorName}', { playerName: note.playerName || tr('Whole team'), date: new Date(note.playedAt).toLocaleDateString(getLocale()), authorName: note.authorName && tr(', by {authorName}', { authorName: note.authorName }) })}
                        </span>
                        <NoteStatus note={note} onChange={load} />
                      </div>
                      <p className="whitespace-pre-line text-body">{note.text}</p>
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
