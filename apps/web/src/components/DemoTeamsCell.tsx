import { useState } from 'react'
import { updateDemoTeams } from '../api/demos'
import type { Demo, DemoSide, Team } from '../types'
import { tr } from '../lib/i18n'

interface DemoTeamsCellProps {
  demo: Demo
  teams: Team[]
  onSaved: () => void
}

function manualTeamId(side: DemoSide): string {
  return side.teams.find((team) => team.source === 'manual')?.id ?? ''
}

function sideLabel(side: DemoSide): string {
  return side.teams.length > 0 ? side.teams.map((team) => team.name).join(' / ') : tr('Untagged')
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
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to tag teams')))
  }

  if (!editing) {
    return (
      <div className="flex items-center gap-3">
        <span title={`T: ${demo.t.players.join(', ')}\nCT: ${demo.ct.players.join(', ')}`}>
          {tr('{t} vs {ct}', { t: sideLabel(demo.t), ct: sideLabel(demo.ct) })}
        </span>
        {demo.canManage && (
          <button type="button" onClick={startEdit} className="btn btn-sm">
            {tr('Tag')}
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
        <label key={label} className="block text-xs text-muted">
          {label}: {side.players.join(', ') || tr('no players')}
          <select
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="mt-1 block w-full field"
          >
            <option value="">{tr('Detect from rosters')}</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {error && <p className="text-xs text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={handleSave} className="btn btn-primary btn-sm">
          {tr('Save')}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="btn btn-sm"
        >
          {tr('Cancel')}
        </button>
      </div>
    </div>
  )
}
