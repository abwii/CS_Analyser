import { METRICS } from '../lib/statHelp'

/** What the numbers of a table mean, folded under it. */
export function MetricsGuide() {
  return (
    <details className="border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
      <summary className="cursor-pointer text-slate-500">What these numbers mean</summary>
      <dl className="mt-2 space-y-1">
        {Object.values(METRICS).map(({ label, help, usual, good }) => (
          <div key={label}>
            <dt className="inline font-medium text-slate-900">{label}</dt>{' '}
            <dd className="inline">
              {help}. Usually {usual}, good at {good}.
            </dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
