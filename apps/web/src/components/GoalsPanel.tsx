import { useState } from 'react'
import type { FormEvent } from 'react'
import { describeTrend, formatStatistic, GOAL_STATES, statisticLabel } from '../lib/progress'
import type { Goal, GoalInput, Statistic } from '../types'

const INPUT = 'mt-1 block rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900'
const LABEL = 'text-xs text-slate-500'

const STATE_STYLES: Record<Goal['state'], string> = {
  waiting: 'bg-slate-100 text-slate-700',
  in_progress: 'bg-amber-50 text-amber-800',
  reached: 'bg-emerald-50 text-emerald-800',
  missed: 'bg-red-50 text-red-800',
}

interface GoalsPanelProps {
  goals: Goal[]
  statistics: Statistic[]
  ofPlayer: boolean
  /** Absent for someone who can only read. */
  onCreate?: (goal: GoalInput) => Promise<void>
  onDelete?: (goal: Goal) => Promise<void>
}

/** The two weeks of a usual training cycle. */
function defaultDeadline(): string {
  return new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().slice(0, 10)
}

export function GoalsPanel({ goals, statistics, ofPlayer, onCreate, onDelete }: GoalsPanelProps) {
  const [stat, setStat] = useState(statistics[0]?.id ?? '')
  const [target, setTarget] = useState('')
  const [dueOn, setDueOn] = useState(defaultDeadline)
  const [saving, setSaving] = useState(false)
  const chosen = statistics.find((statistic) => statistic.id === stat)
  const current = chosen?.official.now ?? chosen?.practice.now ?? null

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    void onCreate?.({ stat, target: Number(target), dueOn }).finally(() => {
      setSaving(false)
      setTarget('')
    })
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <header className="px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Goals</h2>
        <p className="text-xs text-slate-500">Measured on the matches played between the day the goal is set and its deadline.</p>
      </header>
      {goals.length === 0 && (
        <p className="px-4 pb-3 text-sm text-slate-500">
          {onCreate ? 'No goal yet. One at a time is enough: choose what to work on this week.' : 'No goal yet. A captain or a coach sets them.'}
        </p>
      )}
      <ul className="divide-y divide-slate-100 border-t border-slate-100">
        {goals.map((goal) => {
          const statistic = statistics.find((candidate) => candidate.id === goal.stat)
          return (
            statistic && (
              <li key={goal.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm text-slate-600">
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE_STYLES[goal.state]}`}>{GOAL_STATES[goal.state]}</span>
                <span className="min-w-60 flex-1">
                  <span className="font-medium text-slate-900">
                    {statisticLabel(goal.stat, ofPlayer)}: {statistic.higherIsBetter ? 'at least' : 'at most'} {formatStatistic(goal.target, statistic.unit)}
                  </span>{' '}
                  by {new Date(goal.dueOn).toLocaleDateString(undefined, { timeZone: 'UTC' })}
                  <span className="block text-xs">{describeTrend(goal.trend, statistic.unit)}</span>
                </span>
                {onDelete && (
                  <button type="button" onClick={() => void onDelete(goal)} className="text-xs text-red-700 underline">
                    Delete
                  </button>
                )}
              </li>
            )
          )
        })}
      </ul>
      {onCreate && (
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3 border-t border-slate-200 px-4 py-3">
          <label className={LABEL}>
            What
            <select value={stat} onChange={(event) => setStat(event.target.value)} className={INPUT}>
              {statistics.map((statistic) => (
                <option key={statistic.id} value={statistic.id}>
                  {statisticLabel(statistic.id, ofPlayer)}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            {chosen?.higherIsBetter === false ? 'At most' : 'At least'}
            {current !== null && chosen && ` (now ${formatStatistic(current, chosen.unit)})`}
            <input required type="number" min={0} max={5000} step="any" value={target} onChange={(event) => setTarget(event.target.value)} className={`${INPUT} w-28`} />
          </label>
          <label className={LABEL}>
            Deadline
            <input required type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} className={INPUT} />
          </label>
          <button type="submit" disabled={saving} className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50">
            Set the goal
          </button>
        </form>
      )}
    </section>
  )
}
