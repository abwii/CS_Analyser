import { useState } from 'react'
import { updateDemoDetails } from '../api/demos'
import { isAdmin } from '../lib/auth'
import { toDateTimeInput } from '../lib/matchDate'
import { MATCH_TYPE_LABELS, MATCH_TYPES } from '../lib/matchTypes'
import { seasonName } from '../lib/seasons'
import type { Demo, MatchType, Season, Team } from '../types'
import { getLocale, tr } from '../lib/i18n'

interface DemoDetailsCellProps {
  demo: Demo
  /** Teams the demo can be shared with, by administrators. */
  teams: Team[]
  /** Seasons of these teams. */
  seasons: Season[]
  onSaved: () => void
}

export function DemoDetailsCell({ demo, teams, seasons, onSaved }: DemoDetailsCellProps) {
  const [editing, setEditing] = useState(false)
  const [playedAt, setPlayedAt] = useState('')
  const [matchType, setMatchType] = useState<MatchType>(demo.matchType)
  const [sharedWith, setSharedWith] = useState<string[]>(demo.sharedWith)
  const [seasonIds, setSeasonIds] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  function startEdit() {
    setPlayedAt(toDateTimeInput(demo.playedAt))
    setMatchType(demo.matchType)
    setSharedWith(demo.sharedWith)
    setSeasonIds(demo.seasons.map((season) => season.id))
    setError(null)
    setEditing(true)
  }

  function handleSave() {
    updateDemoDetails(demo.id, {
      playedAt: new Date(playedAt).toISOString(),
      matchType,
      sharedWith: isAdmin() ? sharedWith : undefined,
      seasonIds,
    })
      .then(() => {
        setEditing(false)
        onSaved()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to update demo')))
  }

  if (!editing) {
    return (
      <div className="flex items-center gap-3">
        <span>
          {new Date(demo.playedAt).toLocaleDateString(getLocale())}
          <span className="block text-xs text-muted">{MATCH_TYPE_LABELS[demo.matchType]}</span>
          {demo.seasons.map((season) => (
            <span key={season.id} className="block text-xs text-muted">
              {season.name}
            </span>
          ))}
          {isAdmin() && demo.sharedWith.length === 0 && <span className="block text-xs text-warn">{tr('No team sees it')}</span>}
        </span>
        {demo.canManage && (
          <button type="button" onClick={startEdit} className="btn btn-sm">
            {tr('Edit')}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <input
        type="datetime-local"
        aria-label={tr('Match date')}
        value={playedAt}
        onChange={(event) => setPlayedAt(event.target.value)}
        className="block field"
      />
      <select
        aria-label={tr('Match type')}
        value={matchType}
        onChange={(event) => setMatchType(event.target.value as MatchType)}
        className="block field"
      >
        {MATCH_TYPES.map((type) => (
          <option key={type} value={type}>
            {MATCH_TYPE_LABELS[type]}
          </option>
        ))}
      </select>
      {teams.map((team) => {
        const own = seasons.filter((season) => season.teamId === team.id)
        return (
          own.length > 0 && (
            <select
              key={team.id}
              aria-label={tr('Season of {name}', { name: team.name })}
              value={own.find((season) => seasonIds.includes(season.id))?.id ?? ''}
              onChange={(event) => setSeasonIds((ids) => [...ids.filter((id) => !own.some((season) => season.id === id)), event.target.value].filter(Boolean))}
              className="block field"
            >
              <option value="">{teams.length > 1 ? tr('No season of {name}', { name: team.name }) : tr('No season')}</option>
              {own.map((season) => (
                <option key={season.id} value={season.id}>
                  {seasonName(season)}
                </option>
              ))}
            </select>
          )
        )
      })}
      {isAdmin() && teams.length > 0 && (
        <fieldset className="max-h-40 space-y-1 overflow-y-auto text-xs text-body">
          <legend className="text-muted">{tr('Teams that see this demo')}</legend>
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
      {error && <p className="text-xs text-bad">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={!playedAt}
          className="btn btn-primary btn-sm"
        >
          {tr('Save')}
        </button>
        <button type="button" onClick={() => setEditing(false)} className="btn btn-sm">
          {tr('Cancel')}
        </button>
      </div>
    </div>
  )
}
