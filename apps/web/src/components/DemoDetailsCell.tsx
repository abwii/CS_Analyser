import { useState } from 'react'
import { updateDemoDetails } from '../api/demos'
import { isAdmin } from '../lib/auth'
import { toDateTimeInput } from '../lib/matchDate'
import { MATCH_TYPE_LABELS, MATCH_TYPES } from '../lib/matchTypes'
import type { Demo, MatchType, Team } from '../types'

interface DemoDetailsCellProps {
  demo: Demo
  /** Teams the demo can be shared with, by administrators. */
  teams: Team[]
  onSaved: () => void
}

export function DemoDetailsCell({ demo, teams, onSaved }: DemoDetailsCellProps) {
  const [editing, setEditing] = useState(false)
  const [playedAt, setPlayedAt] = useState('')
  const [matchType, setMatchType] = useState<MatchType>(demo.matchType)
  const [sharedWith, setSharedWith] = useState<string[]>(demo.sharedWith)
  const [error, setError] = useState<string | null>(null)

  function startEdit() {
    setPlayedAt(toDateTimeInput(demo.playedAt))
    setMatchType(demo.matchType)
    setSharedWith(demo.sharedWith)
    setError(null)
    setEditing(true)
  }

  function handleSave() {
    updateDemoDetails(demo.id, { playedAt: new Date(playedAt).toISOString(), matchType, sharedWith: isAdmin() ? sharedWith : undefined })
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
          {isAdmin() && demo.sharedWith.length === 0 && <span className="block text-xs text-amber-700">No team sees it</span>}
        </span>
        {demo.canManage && (
          <button type="button" onClick={startEdit} className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700">
            Edit
          </button>
        )}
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
      {isAdmin() && teams.length > 0 && (
        <fieldset className="max-h-40 space-y-1 overflow-y-auto text-xs text-slate-600">
          <legend className="text-slate-500">Teams that see this demo</legend>
          {teams.map((team) => (
            <label key={team.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={sharedWith.includes(team.id)}
                onChange={(event) =>
                  setSharedWith((ids) => (event.target.checked ? [...ids, team.id] : ids.filter((id) => id !== team.id)))
                }
              />
              {team.name}
            </label>
          ))}
        </fieldset>
      )}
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
