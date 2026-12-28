import { useState } from 'react'
import { toDateTimeInput } from '../lib/matchDate'
import { VETO_FORMATS, VETO_ORDERS } from '../lib/vetoOrders'
import type { PlannedMatch, Team, VetoFormat, VetoOrder } from '../types'

const FIELD = 'mt-1 block w-full rounded border border-slate-300 bg-white px-3 py-1.5'

export interface MatchFormValues {
  opponentId: string
  /** Set instead of `opponentId` for a team that is not followed yet. */
  newOpponent: string
  scheduledAt: string
  format: VetoFormat
  vetoOrder: VetoOrder
  startsVeto: boolean
}

interface MatchFormProps {
  opponents: Team[]
  initial?: PlannedMatch
  submitLabel: string
  onSubmit: (values: MatchFormValues) => Promise<void>
  onCancel?: () => void
}

/** Next evening at 8 pm, when most leagues play. */
function defaultDate(): string {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(20, 0, 0, 0)
  return date.toISOString()
}

export function MatchForm({ opponents, initial, submitLabel, onSubmit, onCancel }: MatchFormProps) {
  const [opponentId, setOpponentId] = useState(initial?.opponentId ?? opponents[0]?.id ?? '')
  const [newOpponent, setNewOpponent] = useState('')
  const [scheduledAt, setScheduledAt] = useState(toDateTimeInput(initial?.scheduledAt ?? defaultDate()))
  const [format, setFormat] = useState<VetoFormat>(initial?.format ?? 'BO1')
  const [vetoOrder, setVetoOrder] = useState<VetoOrder>(initial?.vetoOrder ?? 'esl')
  const [startsVeto, setStartsVeto] = useState(initial?.startsVeto ?? true)
  const [error, setError] = useState<string | null>(null)

  const isNew = opponentId === ''

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    onSubmit({
      opponentId,
      newOpponent: isNew ? newOpponent.trim() : '',
      scheduledAt: new Date(scheduledAt).toISOString(),
      format,
      vetoOrder,
      startsVeto,
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to save the match'))
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
      <label>
        Opponent
        <select value={opponentId} onChange={(event) => setOpponentId(event.target.value)} className={FIELD}>
          {opponents.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
          <option value="">New opponent</option>
        </select>
      </label>
      {isNew && (
        <label>
          Name of the new opponent
          <input value={newOpponent} onChange={(event) => setNewOpponent(event.target.value)} className={FIELD} />
        </label>
      )}
      <label>
        Date
        <input type="datetime-local" required value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} className={FIELD} />
      </label>
      <label>
        Format
        <select value={format} onChange={(event) => setFormat(event.target.value as VetoFormat)} className={FIELD}>
          {VETO_FORMATS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      {format === 'BO1' && (
        <label>
          Order of bans
          <select value={vetoOrder} onChange={(event) => setVetoOrder(event.target.value as VetoOrder)} className={FIELD}>
            {VETO_ORDERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-400">Check the rules of your competition</span>
        </label>
      )}
      <label>
        First to ban
        <select value={startsVeto ? 'us' : 'them'} onChange={(event) => setStartsVeto(event.target.value === 'us')} className={FIELD}>
          <option value="us">Your team</option>
          <option value="them">The opponent</option>
        </select>
      </label>
      {error && <p className="text-red-600 sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={isNew && !newOpponent.trim()}
          className="rounded bg-slate-900 px-4 py-1.5 font-medium text-white disabled:opacity-40"
        >
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded border border-slate-300 px-4 py-1.5 text-slate-700">
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
