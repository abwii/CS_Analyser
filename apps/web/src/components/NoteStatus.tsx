import { useState } from 'react'
import { setNoteStatus } from '../api/review'
import { STATUS_LABELS } from '../lib/review'
import type { ReviewNote, ReviewStatus } from '../types'

const STATUS_STYLES: Record<ReviewStatus, string> = {
  to_review: 'border-amber-300 bg-amber-50 text-amber-900',
  seen: 'border-slate-300 bg-white text-slate-700',
  fixed: 'border-emerald-300 bg-emerald-50 text-emerald-900',
}

/** Status of a note, which the player concerned and who manages the team can change. */
export function NoteStatus({ note, onChange }: { note: ReviewNote; onChange: () => void }) {
  const [failed, setFailed] = useState(false)
  const style = `rounded border px-1.5 py-0.5 text-xs ${STATUS_STYLES[note.status]}`

  if (!note.canReview) {
    return <span className={style}>{STATUS_LABELS[note.status]}</span>
  }
  return (
    <span>
      <select
        aria-label="Status of the note"
        value={note.status}
        onChange={(event) => {
          setFailed(false)
          setNoteStatus(note, event.target.value as ReviewStatus).then(onChange, () => setFailed(true))
        }}
        className={style}
      >
        {Object.entries(STATUS_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      {failed && <span className="ml-1 text-xs text-red-600">Not saved</span>}
    </span>
  )
}
