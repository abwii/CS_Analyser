import { useState } from 'react'
import { updateDemoDetails } from '../api/demos'
import { toDateTimeInput } from '../lib/matchDate'
import { MATCH_TYPE_LABELS, MATCH_TYPES } from '../lib/matchTypes'
import type { Demo, MatchType } from '../types'

interface DemoDetailsCellProps {
  demo: Demo
  onSaved: () => void
}

export function DemoDetailsCell({ demo, onSaved }: DemoDetailsCellProps) {
  const [editing, setEditing] = useState(false)
  const [playedAt, setPlayedAt] = useState('')
  const [matchType, setMatchType] = useState<MatchType>(demo.matchType)
  const [error, setError] = useState<string | null>(null)

  function startEdit() {
    setPlayedAt(toDateTimeInput(demo.playedAt))
    setMatchType(demo.matchType)
    setError(null)
    setEditing(true)
  }

  function handleSave() {
    updateDemoDetails(demo.id, { playedAt: new Date(playedAt).toISOString(), matchType })
      .then(() => {
        setEditing(false)
        onSaved()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to update demo'))
  }

  if (!editing) {
    return (
      <div className="flex items-center gap-3">
        <span>
          {new Date(demo.playedAt).toLocaleDateString()}
          <span className="block text-xs text-slate-400">{MATCH_TYPE_LABELS[demo.matchType]}</span>
        </span>
        <button type="button" onClick={startEdit} className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700">
          Edit
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <input
        type="datetime-local"
        aria-label="Match date"
        value={playedAt}
        onChange={(event) => setPlayedAt(event.target.value)}
        className="block rounded border border-slate-300 px-2 py-1 text-sm text-slate-800"
      />
      <select
        aria-label="Match type"
        value={matchType}
        onChange={(event) => setMatchType(event.target.value as MatchType)}
        className="block rounded border border-slate-300 px-2 py-1 text-sm text-slate-800"
      >
        {MATCH_TYPES.map((type) => (
          <option key={type} value={type}>
            {MATCH_TYPE_LABELS[type]}
          </option>
        ))}
      </select>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={!playedAt}
          className="rounded bg-slate-900 px-2 py-1 text-xs font-medium text-white disabled:opacity-40"
        >
          Save
        </button>
        <button type="button" onClick={() => setEditing(false)} className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700">
          Cancel
        </button>
      </div>
    </div>
  )
}
