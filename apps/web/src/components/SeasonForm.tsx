import { useState } from 'react'
import { dayOf } from '../lib/seasons'
import type { Season, SeasonInput } from '../types'
import { tr } from '../lib/i18n'

const FIELD = 'mt-1 block w-full field'

interface SeasonFormProps {
  initial?: Season
  onSubmit: (input: SeasonInput) => Promise<void>
  onCancel?: () => void
}

/** Three months from today, about the length of a season. */
function defaultEnd(): string {
  const date = new Date()
  date.setMonth(date.getMonth() + 3)
  return dayOf(date)
}

export function SeasonForm({ initial, onSubmit, onCancel }: SeasonFormProps) {
  const [competition, setCompetition] = useState(initial?.competition ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [startsOn, setStartsOn] = useState(initial?.startsOn ?? dayOf(new Date()))
  const [endsOn, setEndsOn] = useState(initial?.endsOn ?? defaultEnd())
  const [fill, setFill] = useState(!initial)
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    onSubmit({ competition: competition.trim(), name: name.trim(), startsOn, endsOn, fill }).catch((err: unknown) =>
      setError(err instanceof Error ? err.message : tr('failed to save the season')),
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3 text-sm text-body sm:grid-cols-2">
      <label>
        {tr('Competition')}
        <input required maxLength={60} placeholder={tr('League or tournament')} value={competition} onChange={(event) => setCompetition(event.target.value)} className={FIELD} />
      </label>
      <label>
        {tr('Season, if it has several')}
        <input maxLength={60} placeholder={tr('Spring, division 2')} value={name} onChange={(event) => setName(event.target.value)} className={FIELD} />
      </label>
      <label>
        {tr('First day')}
        <input type="date" required value={startsOn} onChange={(event) => setStartsOn(event.target.value)} className={FIELD} />
      </label>
      <label>
        {tr('Last day')}
        <input type="date" required min={startsOn} value={endsOn} onChange={(event) => setEndsOn(event.target.value)} className={FIELD} />
      </label>
      <label className="flex items-start gap-2 sm:col-span-2">
        <input type="checkbox" checked={fill} onChange={(event) => setFill(event.target.checked)} className="mt-1" />
        <span>
          {tr('Add the officials you already played on these dates')}
          <span className="block text-xs text-muted">{tr('Those that are in another season stay there.')}</span>
        </span>
      </label>
      {error && <p className="text-bad sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={!competition.trim()} className="btn btn-primary">
          {initial ? tr('Save') : tr('Create the season')}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn">
            {tr('Cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
