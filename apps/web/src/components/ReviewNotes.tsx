import { useState } from 'react'
import type { FormEvent } from 'react'
import { createNote, deleteNote } from '../api/review'
import { formatClock } from '../lib/rounds'
import type { DemoReview, ReviewNote, ReviewNoteInput, ReviewShape } from '../types'
import { NoteStatus } from './NoteStatus'
import { tr } from '../lib/i18n'

const MAX_LENGTH = 500
const TOOLS: { kind: ReviewShape['kind']; label: string }[] = [
  { kind: 'arrow', label: tr('Draw an arrow') },
  { kind: 'zone', label: tr('Draw a zone') },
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
      setError(err instanceof Error ? err.message : tr('failed to save the note'))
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
    <section className="card text-sm">
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h2 className="font-medium text-ink">{tr('Notes')}</h2>
        {!draft && teams.length > 0 && (
          <button
            type="button"
            onClick={() => onDraft({ text: '', playerId: '', shapes: [] })}
            className="btn btn-primary btn-sm"
          >
            {tr('Add a note here')}
          </button>
        )}
      </header>

      {draft && (
        <form onSubmit={handleSubmit} className="space-y-2 border-b border-line bg-sunken p-3">
          <p className="text-xs text-muted">
            {tr('At {time} in round {round}', { time: formatClock(instant.seconds), round: instant.round })}
          </p>
          <textarea
            aria-label={tr('Text of the note')}
            required
            autoFocus
            rows={3}
            maxLength={MAX_LENGTH}
            value={draft.text}
            onChange={(event) => onDraft({ ...draft, text: event.target.value })}
            placeholder={tr('What to change next time')}
            className="w-full field"
          />
          <div className="flex flex-wrap items-center gap-2">
            {teams.length > 1 && (
              <select
                aria-label={tr('Team')}
                value={teamId}
                onChange={(event) => {
                  setTeamId(event.target.value)
                  onDraft({ ...draft, playerId: '' })
                }}
                className="field field-sm"
              >
                {teams.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label={tr('For whom')}
              value={draft.playerId}
              onChange={(event) => onDraft({ ...draft, playerId: event.target.value })}
              className="field field-sm"
            >
              <option value="">{tr('For the whole team')}</option>
              {team?.players.map((player) => (
                <option key={player.id} value={player.id}>
                  {tr('For {name}', { name: player.name })}
                </option>
              ))}
            </select>
            {TOOLS.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                aria-pressed={tool === kind}
                onClick={() => onTool(tool === kind ? null : kind)}
                className={`${TOGGLE} ${tool === kind ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface text-body'}`}
              >
                {label}
              </button>
            ))}
            {draft.shapes.length > 0 && (
              <button
                type="button"
                onClick={() => onDraft({ ...draft, shapes: draft.shapes.slice(0, -1) })}
                className={`${TOGGLE} border-line-strong bg-surface text-body`}
              >
                {tr('Undo last shape')}
              </button>
            )}
          </div>
          {tool && <p className="text-xs text-muted">{tr('Press on the map, drag, and release.')}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="btn btn-primary btn-sm">
              {tr('Save the note')}
            </button>
            <button type="button" onClick={close} className="px-2 py-1 text-xs text-body">
              {tr('Cancel')}
            </button>
          </div>
        </form>
      )}
      {error && <p className="px-3 pt-2 text-xs text-bad">{error}</p>}

      {notes.length === 0 ? (
        <p className="px-3 py-3 text-xs text-muted">
          {teams.length > 0
            ? tr('No note yet. Pause on what matters and say it: the player finds it in their review list.')
            : tr('Give one of your teams access to this demo to keep notes on it.')}
        </p>
      ) : (
        <ul className="max-h-64 divide-y divide-line overflow-y-auto">
          {[...notes]
            .sort((a, b) => a.round - b.round || a.seconds - b.seconds)
            .map((note) => (
              <li key={note.id} className="space-y-1 px-3 py-2">
                <div className="flex items-center gap-2 text-xs">
                  <button type="button" onClick={() => onOpen(note)} className="whitespace-nowrap tabular-nums text-ink underline">
                    R{note.round} {formatClock(note.seconds)}
                  </button>
                  <span className="mr-auto min-w-0 truncate text-muted">{note.playerName || tr('Whole team')}</span>
                  <NoteStatus note={note} onChange={onChange} />
                  {note.canDelete && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => window.confirm(tr('Delete this note?')) && void run(() => deleteNote(note))}
                      className="text-bad underline"
                    >
                      {tr('Delete')}
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-line text-body wrap-anywhere">{note.text}</p>
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}
