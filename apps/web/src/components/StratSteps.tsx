import { consoleCommand, describeThrow } from '../lib/lineups'
import { formatCallout, formatClock } from '../lib/rounds'
import { STEP_LABELS } from '../lib/strats'
import type { StratStep } from '../types'
import { CopyCommand } from './CopyCommand'

/** What a player does, minute by minute. */
export function StratSteps({ steps }: { steps: StratStep[] }) {
  return (
    <ul className="space-y-0.5">
      {steps.map((step, index) => (
        <li key={index} className="flex gap-2">
          <span className="w-8 shrink-0 tabular-nums text-muted">{formatClock(step.seconds)}</span>
          <span className="min-w-0 flex-1">
            {STEP_LABELS[step.kind]} {formatCallout(step.place)}
            {step.throw && step.from && (
              <details className="print:hidden">
                <summary className="cursor-pointer text-muted">{describeThrow(step.throw)}</summary>
                <CopyCommand command={consoleCommand({ ...step.throw, from: step.from })} className="py-1" />
              </details>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}
