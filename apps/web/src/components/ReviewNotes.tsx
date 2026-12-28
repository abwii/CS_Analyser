import { useState } from 'react'
import type { FormEvent } from 'react'
import { createNote, deleteNote } from '../api/review'
import { formatClock } from '../lib/rounds'
import type { DemoReview, ReviewNote, ReviewNoteInput, ReviewShape } from '../types'
import { NoteStatus } from './NoteStatus'

const MAX_LENGTH = 500
const TOOLS: { kind: ReviewShape['kind']; label: string }[] = [
  { kind: 'arrow', label: 'Draw an arrow' },
  { kind: 'zone', label: 'Draw a zone' },
]

export type NoteDraft = Pick<ReviewNoteInput, 'text' | 'playerId' | 'shapes'>

interface ReviewNotesProps {
  demoId: string
  teams: DemoReview['teams']
  notes: ReviewNote[]
  /** Where the replay stands: a new note goes there. */
  instant: { round: number; seconds: number }
  draft: NoteDraft | null
  onDraft: (draft: NoteDraft | null) => void
  tool: ReviewShape['kind'] | null
  onTool: (tool: ReviewShape['kind'] | null) => void
  onOpen: (note: ReviewNote) => void
  /** Called after a note was added, changed or removed. */
  onChange: () => void
}

const TOGGLE = 'rounded border px-2 py-1 text-xs'

export function ReviewNotes({ demoId, teams, notes, instant, draft, onDraft, tool, onTool, onOpen, onChange }: ReviewNotesProps) {
  const [teamId, setTeamId] = useState(teams[0]?.id ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const team = teams.find((candidate) => candidate.id === teamId)

  function close() {
    onDraft(null)
    onTool(null)
    setError(null)
  }

  async function run(action: () => Promise<unknown>, after?: () => void) {
    setSaving(true)
    setError(null)
    try {
      await action()
      after?.()
      onChange()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed to save the note')
    } finally {
      setSaving(false)
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (draft) {
      void run(() => createNote(teamId, { ...draft, demoId, ...instant }), close)
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white text-sm">
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <h2 className="font-medium text-slate-800">Notes</h2>
        {!draft && teams.length > 0 && (
          <button
            type="button"
            onClick={() => onDraft({ text: '', playerId: '', shapes: [] })}
            className="rounded bg-slate-900 px-2 py-1 text-xs font-medium text-white"
          >
            Add a note here
          </button>
        )}
      </header>

      {draft && (
        <form onSubmit={handleSubmit} className="space-y-2 border-b border-slate-200 bg-slate-50 p-3">
          <p className="text-xs text-slate-500">
            At {formatClock(instant.seconds)} in round {instant.round}
          </p>
          <textarea
            aria-label="Text of the note"
            required
            autoFocus
            rows={3}
            maxLength={MAX_LENGTH}
            value={draft.text}
            onChange={(event) => onDraft({ ...draft, text: event.target.value })}
            placeholder="What to change next time"
            className="w-full rounded border border-slate-300 px-2 py-1"
          />
          <div className="flex flex-wrap items-center gap-2">
            {teams.length > 1 && (
              <select
                aria-label="Team"
                value={teamId}
                onChange={(event) => {
                  setTeamId(event.target.value)
                  onDraft({ ...draft, playerId: '' })
                }}
                className="rounded border border-slate-300 px-1 py-1 text-xs"
              >
                {teams.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="For whom"
              value={draft.playerId}
              onChange={(event) => onDraft({ ...draft, playerId: event.target.value })}
              className="rounded border border-slate-300 px-1 py-1 text-xs"
            >
              <option value="">For the whole team</option>
              {team?.players.map((player) => (
                <option key={player.id} value={player.id}>
                  For {player.name}
                </option>
              ))}
            </select>
            {TOOLS.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                aria-pressed={tool === kind}
                onClick={() => onTool(tool === kind ? null : kind)}
                className={`${TOGGLE} ${tool === kind ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700'}`}
              >
                {label}
              </button>
            ))}
            {draft.shapes.length > 0 && (
              <button
                type="button"
                onClick={() => onDraft({ ...draft, shapes: draft.shapes.slice(0, -1) })}
                className={`${TOGGLE} border-slate-300 bg-white text-slate-700`}
              >
                Undo last shape
              </button>
            )}
          </div>
          {tool && <p className="text-xs text-slate-500">Press on the map, drag, and release.</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-50">
              Save the note
            </button>
            <button type="button" onClick={close} className="px-2 py-1 text-xs text-slate-600">
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <p className="px-3 pt-2 text-xs text-red-600">{error}</p>}

      {notes.length === 0 ? (
        <p className="px-3 py-3 text-xs text-slate-500">
          {teams.length > 0
            ? 'No note yet. Pause on what matters and say it: the player finds it in their review list.'
            : 'Give one of your teams access to this demo to keep notes on it.'}
        </p>
      ) : (
        <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
          {[...notes]
            .sort((a, b) => a.round - b.round || a.seconds - b.seconds)
            .map((note) => (
              <li key={note.id} className="space-y-1 px-3 py-2">
                <div className="flex items-center gap-2 text-xs">
                  <button type="button" onClick={() => onOpen(note)} className="whitespace-nowrap tabular-nums text-slate-900 underline">
                    R{note.round} {formatClock(note.seconds)}
                  </button>
                  <span className="mr-auto truncate text-slate-500">{note.playerName || 'Whole team'}</span>
                  <NoteStatus note={note} onChange={onChange} />
                  {note.canDelete && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => window.confirm('Delete this note?') && void run(() => deleteNote(note))}
                      className="text-red-700 underline"
                    >
                      Delete
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-line text-slate-700">{note.text}</p>
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}
