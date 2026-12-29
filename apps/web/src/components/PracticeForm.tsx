import { useState } from 'react'
import { toDateTimeInput } from '../lib/matchDate'
import { formatMapName } from '../lib/rounds'
import { MEASURES } from '../lib/teamwork'
import type { PracticeInput, TeamMeasureId } from '../types'

const FIELD = 'mt-1 block w-full field'

export type PracticeFormValues = Omit<PracticeInput, 'program'>

interface PracticeFormProps {
  maps: string[]
  initial: PracticeFormValues
  submitLabel: string
  onSubmit: (values: PracticeFormValues) => Promise<void>
  onCancel: () => void
}

export function PracticeForm({ maps, initial, submitLabel, onSubmit, onCancel }: PracticeFormProps) {
  const [values, setValues] = useState(initial)
  const [date, setDate] = useState(toDateTimeInput(initial.scheduledAt))
  const [error, setError] = useState<string | null>(null)

  const set = (change: Partial<PracticeFormValues>) => setValues((current) => ({ ...current, ...change }))

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    onSubmit({ ...values, scheduledAt: new Date(date).toISOString() }).catch((err: unknown) =>
      setError(err instanceof Error ? err.message : 'failed to save the practice'),
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3 text-sm text-body sm:grid-cols-2">
      <label>
        Date
        <input type="datetime-local" required value={date} onChange={(event) => setDate(event.target.value)} className={FIELD} />
      </label>
      <label>
        Opponent
        <input value={values.opponent} maxLength={100} placeholder="Nobody yet" onChange={(event) => set({ opponent: event.target.value })} className={FIELD} />
      </label>
      <label>
        Map
        <select value={values.mapName} onChange={(event) => set({ mapName: event.target.value })} className={FIELD}>
          <option value="">Any map</option>
          {maps.map((name) => (
            <option key={name} value={name}>
              {formatMapName(name)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Number to improve
        <select value={values.measure} onChange={(event) => set({ measure: event.target.value as TeamMeasureId | '' })} className={FIELD}>
          <option value="">None</option>
          {(Object.keys(MEASURES) as TeamMeasureId[]).map((id) => (
            <option key={id} value={id}>
              {MEASURES[id].label}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted">Compared with your matches once the demo is in</span>
      </label>
      <label className="sm:col-span-2">
        Goal, in your words
        <input
          value={values.goal}
          maxLength={200}
          placeholder="Retake together, never one by one"
          onChange={(event) => set({ goal: event.target.value })}
          className={FIELD}
        />
      </label>
      {error && <p className="text-bad sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className="btn btn-primary">
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="btn">
          Cancel
        </button>
      </div>
    </form>
  )
}
