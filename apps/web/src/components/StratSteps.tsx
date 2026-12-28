import { formatCallout, formatClock } from '../lib/rounds'
import { STEP_LABELS } from '../lib/strats'
import type { StratStep } from '../types'

/** What a player does, minute by minute. */
export function StratSteps({ steps }: { steps: StratStep[] }) {
  return (
    <ul className="space-y-0.5">
      {steps.map((step, index) => (
        <li key={index} className="flex gap-2">
          <span className="w-8 shrink-0 tabular-nums text-slate-400">{formatClock(step.seconds)}</span>
          <span>
            {STEP_LABELS[step.kind]} {formatCallout(step.place)}
          </span>
        </li>
      ))}
    </ul>
  )
}
