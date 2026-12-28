import { useState } from 'react'
import { updateDemoTeams } from '../api/demos'
import type { Demo, DemoSide, Team } from '../types'

interface DemoTeamsCellProps {
  demo: Demo
  teams: Team[]
  onSaved: () => void
}

function manualTeamId(side: DemoSide): string {
  return side.teams.find((team) => team.source === 'manual')?.id ?? ''
}

function sideLabel(side: DemoSide): string {
  return side.teams.length > 0 ? side.teams.map((team) => team.name).join(' / ') : 'Untagged'
}

export function DemoTeamsCell({ demo, teams, onSaved }: DemoTeamsCellProps) {
  const [editing, setEditing] = useState(false)
  const [tId, setTId] = useState('')
  const [ctId, setCtId] = useState('')
  const [error, setError] = useState<string | null>(null)

  function startEdit() {
    setTId(manualTeamId(demo.t))
    setCtId(manualTeamId(demo.ct))
    setError(null)
    setEditing(true)
  }

  function handleSave() {
    updateDemoTeams(demo.id, { t: tId || null, ct: ctId || null })
      .then(() => {
        setEditing(false)
        onSaved()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to tag teams'))
  }

  if (!editing) {
    return (
      <div className="flex items-center gap-3">
        <span title={`T: ${demo.t.players.join(', ')}\nCT: ${demo.ct.players.join(', ')}`}>
          {sideLabel(demo.t)} vs {sideLabel(demo.ct)}
        </span>
        {demo.canManage && (
          <button type="button" onClick={startEdit} className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700">
            Tag
          </button>
        )}
      </div>
    )
  }

  const sides = [
    { label: 'T', side: demo.t, value: tId, onChange: setTId },
    { label: 'CT', side: demo.ct, value: ctId, onChange: setCtId },
  ]

  return (
    <div className="space-y-2">
      {sides.map(({ label, side, value, onChange }) => (
        <label key={label} className="block text-xs text-slate-500">
          {label}: {side.players.join(', ') || 'no players'}
          <select
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1 text-sm text-slate-800"
          >
            <option value="">Detect from rosters</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={handleSave} className="rounded bg-slate-900 px-2 py-1 text-xs font-medium text-white">
          Save
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
