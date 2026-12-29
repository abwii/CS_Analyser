import { METRICS } from '../lib/statHelp'
import { tr } from '../lib/i18n'

/** What the numbers of a table mean, folded under it. */
export function MetricsGuide() {
  return (
    <details className="border-t border-line px-4 py-3 text-xs text-body">
      <summary className="cursor-pointer text-muted">{tr('What these numbers mean')}</summary>
      <dl className="mt-2 space-y-1">
        {Object.values(METRICS).map(({ label, help, usual, good }) => (
          <div key={label}>
            <dt className="inline font-medium text-ink">{label}</dt>{' '}
            <dd className="inline">
              {tr('{help}. Usually {usual}, good at {good}.', { help, usual, good })}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
