import { useState } from 'react'
import type { FormEvent } from 'react'
import { deleteGrenade } from '../api/grenades'
import { updateStrat } from '../api/strats'
import { consoleCommand, describeThrow, lineupName, stepOf, withStep } from '../lib/lineups'
import { SIDE_LABELS, formatMapName } from '../lib/rounds'
import { MAX_STEPS, parseClock } from '../lib/strats'
import type { SavedGrenade, Strat } from '../types'
import { CopyCommand } from './CopyCommand'

/** Gives a grenade of the book to a role of a strat. */
function AddToStrat({ grenade, strats, teamId, onDone }: { grenade: SavedGrenade; strats: Strat[]; teamId: string; onDone: (message: string) => void }) {
  const [stratId, setStratId] = useState(strats[0].id)
  const [role, setRole] = useState(0)
  const [clock, setClock] = useState('0:20')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const strat = strats.find((item) => item.id === stratId) ?? strats[0]

  async function submit(event: FormEvent) {
    event.preventDefault()
    const seconds = parseClock(clock)
    const changed = seconds === null ? null : withStep(strat, role, stepOf(grenade, seconds))
    if (!changed) {
      setError(seconds === null ? 'Write the time as 0:35, or as seconds.' : `This player already has ${MAX_STEPS} things to do.`)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateStrat(teamId, strat.id, changed)
      onDone(`${grenade.name} added to "${strat.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed to change the strat')
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-wrap items-end gap-2 rounded bg-sunken p-2 text-xs text-muted">
      <label className="min-w-36 flex-1">
        Strat
        <select
          value={strat.id}
          onChange={(event) => {
            setStratId(event.target.value)
            setRole(0)
          }}
          className="field field-sm mt-1 block w-full"
        >
          {strats.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Role
        <select value={role} onChange={(event) => setRole(Number(event.target.value))} className="field field-sm mt-1 block">
          {strat.roles.map((item, index) => (
            <option key={index} value={index}>
              {item.name || `Player ${index + 1}`}
            </option>
          ))}
        </select>
      </label>
      <label>
        Time
        <input value={clock} onChange={(event) => setClock(event.target.value)} className="field field-sm mt-1 block w-16 tabular-nums" />
      </label>
      <button type="submit" disabled={saving} className="btn btn-sm btn-primary">
        Add
      </button>
      {error && <p className="w-full text-bad">{error}</p>}
    </form>
  )
}

interface GrenadeBookProps {
  teamId: string
  mapName: string
  grenades: SavedGrenade[]
  strats: Strat[]
  manages: boolean
  onChange: (message: string) => void
}

/** The grenades a team chose to know on a map. */
export function GrenadeBook({ teamId, mapName, grenades, strats, manages, onChange }: GrenadeBookProps) {
  const [adding, setAdding] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (grenades.length === 0) {
    return (
      <p className="card p-4 text-sm text-body">
        Nothing on {formatMapName(mapName)} yet.{' '}
        {manages ? 'Choose a grenade on the radar, then one of the ways to throw it, and add it here.' : 'The captain or the coach chooses them.'}
      </p>
    )
  }

  return (
    <>
      {error && <p className="text-sm text-bad">{error}</p>}
      <ul className="grid gap-3 md:grid-cols-2">
        {grenades.map((grenade) => {
          const fitting = strats.filter((strat) => strat.side === grenade.side && strat.roles.length > 0)
          return (
            <li key={grenade.id} className="space-y-2 card p-4 text-sm text-body">
              <div>
                <h3 className="font-medium text-ink">{grenade.name}</h3>
                <p className="text-xs text-muted">
                  {SIDE_LABELS[grenade.side]} side, {lineupName(grenade)}
                </p>
              </div>
              <p>
                {describeThrow(grenade)}
                {!grenade.steady && <span className="text-warn">, on the move: only the direction is sure</span>}
              </p>
              {grenade.note && <p>{grenade.note}</p>}
              <CopyCommand command={consoleCommand(grenade)} />
              {manages && (
                <div className="flex gap-4 text-xs">
                  {fitting.length > 0 && (
                    <button type="button" aria-expanded={adding === grenade.id} onClick={() => setAdding(adding === grenade.id ? '' : grenade.id)} className="underline">
                      Add to a strat
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Remove "${grenade.name}" from the book?`)) {
                        deleteGrenade(teamId, grenade.id).then(
                          () => onChange(`${grenade.name} removed.`),
                          (err: unknown) => setError(err instanceof Error ? err.message : 'failed to remove the grenade'),
                        )
                      }
                    }}
                    className="text-bad underline"
                  >
                    Remove
                  </button>
                </div>
              )}
              {adding === grenade.id && (
                <AddToStrat
                  grenade={grenade}
                  strats={fitting}
                  teamId={teamId}
                  onDone={(message) => {
                    setAdding('')
                    onChange(message)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}
