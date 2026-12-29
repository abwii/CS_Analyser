import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { BUY_LABELS, SIDE_LABELS, formatCallout, formatClock, formatMapName } from '../lib/rounds'
import { emptyRole, MAX_STEPS, parseClock, STEP_LABELS, STRAT_PLAYERS, STRAT_TYPE_LABELS } from '../lib/strats'
import type { Buy, Side, StratInput, StratRole, StratStep, StratStepKind, StratType, TeamMember } from '../types'
import { tr } from '../lib/i18n'

const INPUT = 'field'
const LABEL = 'block text-xs text-muted'

interface StratFormProps {
  initial: StratInput
  maps: string[]
  places: Record<string, string[]>
  players: TeamMember[]
  onSubmit: (strat: StratInput) => Promise<void>
  onCancel: () => void
}

/** The text being typed is kept apart: "1:" is no time yet. */
interface EditedStep extends StratStep {
  clock: string
}
type EditedRole = Omit<StratRole, 'steps'> & { steps: EditedStep[] }

function toEdited(role: StratRole): EditedRole {
  return {
    ...role,
    zone: formatCallout(role.zone),
    steps: role.steps.map((step) => ({ ...step, place: formatCallout(step.place), clock: formatClock(step.seconds) })),
  }
}

/** A place known by the game goes back to its own name, so that rounds can be compared with it. */
function toKnownPlace(text: string, places: string[]): string {
  const name = text.trim()
  return places.find((place) => formatCallout(place).toLowerCase() === name.toLowerCase()) ?? name
}

function StepRow({ step, listId, onChange, onRemove }: {
  step: EditedStep
  listId: string
  onChange: (step: EditedStep) => void
  onRemove: () => void
}) {
  return (
    <li className="flex flex-wrap items-center gap-2">
      <input
        aria-label={tr('Time in the round')}
        value={step.clock}
        onChange={(event) => onChange({ ...step, clock: event.target.value })}
        className={`${INPUT} w-16 tabular-nums ${parseClock(step.clock) === null ? 'border-bad' : ''}`}
      />
      <select
        aria-label={tr('What to do')}
        value={step.kind}
        onChange={(event) => onChange({ ...step, kind: event.target.value as StratStepKind, from: undefined, to: undefined, throw: undefined })}
        className={INPUT}
      >
        {Object.entries(STEP_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <input
        aria-label={tr('Place')}
        required
        list={listId}
        maxLength={64}
        value={step.place}
        // The exact points and the throw came with the place.
        onChange={(event) => onChange({ ...step, place: event.target.value, from: undefined, to: undefined, throw: undefined })}
        className={`${INPUT} min-w-0 flex-1`}
      />
      <button type="button" onClick={onRemove} aria-label={tr('Remove this step')} className="px-1 text-xs text-bad underline">
        {tr('Remove')}
      </button>
    </li>
  )
}

export function StratForm({ initial, maps, places, players, onSubmit, onCancel }: StratFormProps) {
  const listId = useId()
  const [strat, setStrat] = useState(initial)
  const [roles, setRoles] = useState(() => initial.roles.map(toEdited))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const known = places[strat.mapName] ?? []

  function changeRole(index: number, change: Partial<EditedRole>) {
    setRoles((current) => current.map((role, position) => (position === index ? { ...role, ...change } : role)))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (roles.some((role) => role.steps.some((step) => parseClock(step.clock) === null))) {
      setError(tr('Write times as 0:35, or as seconds.'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSubmit({
        ...strat,
        roles: roles.map((role) => ({
          ...role,
          zone: toKnownPlace(role.zone, known),
          steps: role.steps.map(({ clock, ...step }) => ({ ...step, seconds: parseClock(clock) ?? 0, place: toKnownPlace(step.place, known) })),
        })),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('failed to save the strat'))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <datalist id={listId}>
        {known.map((place) => (
          <option key={place} value={formatCallout(place)} />
        ))}
      </datalist>

      <section className="space-y-3 card p-4">
        <div className="flex flex-wrap gap-3">
          <label className={`${LABEL} min-w-48 flex-1`}>
            {tr('Name')}
            <input
              required
              maxLength={80}
              value={strat.name}
              onChange={(event) => setStrat({ ...strat, name: event.target.value })}
              className={`${INPUT} mt-1 block w-full`}
            />
          </label>
          <label className={LABEL}>
            {tr('Map')}
            <select value={strat.mapName} onChange={(event) => setStrat({ ...strat, mapName: event.target.value })} className={`${INPUT} mt-1 block`}>
              {maps.map((map) => (
                <option key={map} value={map}>
                  {formatMapName(map)}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            {tr('Side')}
            <select value={strat.side} onChange={(event) => setStrat({ ...strat, side: event.target.value as Side })} className={`${INPUT} mt-1 block`}>
              {Object.entries(SIDE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            {tr('Type')}
            <select value={strat.type} onChange={(event) => setStrat({ ...strat, type: event.target.value as StratType })} className={`${INPUT} mt-1 block`}>
              {Object.entries(STRAT_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            {tr('Buy')}
            <select value={strat.buy} onChange={(event) => setStrat({ ...strat, buy: event.target.value as Buy | '' })} className={`${INPUT} mt-1 block`}>
              <option value="">{tr('Any')}</option>
              {Object.entries(BUY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={LABEL}>
          {tr('The idea in one or two sentences')}
          <textarea
            rows={2}
            maxLength={500}
            value={strat.description}
            onChange={(event) => setStrat({ ...strat, description: event.target.value })}
            className={`${INPUT} mt-1 block w-full`}
          />
        </label>
        <label className={LABEL}>
          {tr('How to beat it, if an opponent plays it')}
          <textarea
            rows={2}
            maxLength={500}
            value={strat.counter}
            onChange={(event) => setStrat({ ...strat, counter: event.target.value })}
            className={`${INPUT} mt-1 block w-full`}
          />
        </label>
      </section>

      {roles.map((role, index) => (
        <fieldset key={index} className="space-y-3 card p-4">
          <legend className="px-1 text-sm font-medium text-ink">{tr('Player {index}', { index: index + 1 })}</legend>
          <div className="flex flex-wrap gap-3">
            <label className={LABEL}>
              {tr('Player')}
              <select value={role.playerId} onChange={(event) => changeRole(index, { playerId: event.target.value })} className={`${INPUT} mt-1 block`}>
                <option value="">{tr('Not decided')}</option>
                {players.map((player) => (
                  <option key={player.playerId} value={player.playerId}>
                    {player.name}
                  </option>
                ))}
                {role.playerId && !players.some((player) => player.playerId === role.playerId) && (
                  <option value={role.playerId}>{tr('No longer in the roster')}</option>
                )}
              </select>
            </label>
            <label className={LABEL}>
              {tr('Role')}
              <input maxLength={80} value={role.name} onChange={(event) => changeRole(index, { name: event.target.value })} className={`${INPUT} mt-1 block w-36`} />
            </label>
            <label className={LABEL}>
              {tr('Zone')}
              <input
                list={listId}
                maxLength={64}
                value={role.zone}
                onChange={(event) => changeRole(index, { zone: event.target.value })}
                className={`${INPUT} mt-1 block w-40`}
              />
            </label>
            <label className={`${LABEL} min-w-48 flex-1`}>
              {tr('What to do')}
              <input maxLength={500} value={role.task} onChange={(event) => changeRole(index, { task: event.target.value })} className={`${INPUT} mt-1 block w-full`} />
            </label>
          </div>
          <ul className="space-y-2">
            {role.steps.map((step, position) => (
              <StepRow
                key={position}
                step={step}
                listId={listId}
                onChange={(next) => changeRole(index, { steps: role.steps.map((other, at) => (at === position ? next : other)) })}
                onRemove={() => changeRole(index, { steps: role.steps.filter((_, at) => at !== position) })}
              />
            ))}
          </ul>
          <div className="flex gap-4 text-xs text-body">
            <button
              type="button"
              disabled={role.steps.length >= MAX_STEPS}
              onClick={() => {
                const clock = role.steps[role.steps.length - 1]?.clock ?? '0:10'
                changeRole(index, { steps: [...role.steps, { seconds: 0, clock, kind: 'smoke', place: '' }] })
              }}
              className="underline disabled:opacity-40"
            >
              {tr('Add a step')}
            </button>
            <button type="button" onClick={() => setRoles(roles.filter((_, position) => position !== index))} className="underline">
              {tr('Remove this player')}
            </button>
          </div>
        </fieldset>
      ))}

      {roles.length < STRAT_PLAYERS && (
        <button type="button" onClick={() => setRoles([...roles, toEdited(emptyRole())])} className="text-sm text-body underline">
          {tr('Add a player')}
        </button>
      )}

      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex gap-3">
        <button type="submit" disabled={saving} className="btn btn-primary">
          {tr('Save the strat')}
        </button>
        <button type="button" onClick={onCancel} className="px-2 text-sm text-body">
          {tr('Cancel')}
        </button>
      </div>
    </form>
  )
}
