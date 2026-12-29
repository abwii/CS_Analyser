import { useEffect, useState } from 'react'
import { fetchMonitoring } from '../api/monitoring'
import { formatDuration, secondsSince } from '../lib/duration'
import type { AlertKind, Monitoring } from '../types'
import { getLocale, tr } from '../lib/i18n'

const REFRESH_MS = 30_000

const ALERT_TEXTS: Record<AlertKind, string> = {
  worker_stopped: tr('The worker has stopped: demos are no longer processed.'),
  queue_stuck: tr('The worker runs, but the demos no longer move forward.'),
  many_failures: tr('Many demos fail. The reasons are below.'),
}

const milliseconds = (value: number) => (value < 1000 ? `${value} ms` : `${value / 1000} s`)

/** Whether demos are processed, how fast, and why some are not. */
export function MonitoringPanel() {
  const [state, setState] = useState<Monitoring | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = () =>
      fetchMonitoring()
        .then((data) => {
          if (!cancelled) {
            setState(data)
            setError(null)
          }
        })
        .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the monitoring')))
    void load()
    const timer = setInterval(() => void load(), REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  if (error) {
    return (
      <p role="alert" className="text-sm text-bad">
        {error}
      </p>
    )
  }
  if (!state) {
    return <p className="text-sm text-muted">{tr('Asking the server')}</p>
  }
  const { queue, processing, requests } = state
  const figures = [
    {
      label: tr('Worker'),
      value: queue.workerRunning ? tr('Running') : tr('Stopped'),
      tone: queue.workerRunning ? 'text-good' : 'text-bad',
      detail: queue.workerSeenAt ? tr('seen {duration} ago', { duration: formatDuration(secondsSince(queue.workerSeenAt)) }) : tr('never seen'),
    },
    {
      label: tr('Demos waiting'),
      value: String(queue.waiting),
      detail: queue.oldestSince ? tr('the oldest for {duration}', { duration: formatDuration(secondsSince(queue.oldestSince)) }) : tr('nothing to do'),
    },
    {
      label: tr('Demos in 24 hours'),
      value: String(processing.finished),
      detail: tr('{failed} failed', { failed: processing.failed }),
    },
    {
      label: tr('Time for a demo'),
      value: processing.medianSeconds === null ? tr('None yet') : formatDuration(processing.medianSeconds),
      detail: processing.longestSeconds === null ? tr('in 24 hours') : tr('usually, {duration} at most', { duration: formatDuration(processing.longestSeconds) }),
    },
  ]
  return (
    <div className="card divide-y divide-line">
      {state.alerts.length > 0 && (
        <ul role="alert" className="space-y-1 bg-bad-soft px-4 py-3 text-sm text-bad">
          {state.alerts.map((alert) => (
            <li key={alert.kind}>
              {tr('{alert} Since {date}.', { alert: ALERT_TEXTS[alert.kind], date: new Date(alert.since).toLocaleString(getLocale()) })}
            </li>
          ))}
        </ul>
      )}
      <dl className="grid grid-cols-2 gap-4 px-4 py-3 lg:grid-cols-4">
        {figures.map((figure) => (
          <div key={figure.label}>
            <dt className="text-xs text-muted">{figure.label}</dt>
            <dd className={`text-2xl font-semibold tabular-nums ${figure.tone ?? 'text-ink'}`}>{figure.value}</dd>
            <dd className="text-xs text-muted">{figure.detail}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 px-4 py-3 text-sm text-body">
        <p>
          {requests.requests === 0
            ? tr('No request in the last hour.')
            : tr('{requests} requests in the last hour, {errors} of them failed. 95 out of 100 took less than {within}.', { requests: requests.requests, errors: requests.errors, within: milliseconds(requests.within) })}
        </p>
        {requests.slowest.length > 0 && (
          <details>
            <summary className="cursor-pointer text-muted">{tr('Slowest requests')}</summary>
            <ul className="mt-1 space-y-0.5 text-xs">
              {requests.slowest.map((route) => (
                <li key={route.route} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{route.route}</span>
                  <span className="whitespace-nowrap tabular-nums text-muted">
                    {tr('{within}, {requests} times', { within: milliseconds(route.within), requests: route.requests })}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {!state.told && (
          <p className="text-muted">{tr('Nobody is told when something goes wrong. Set ALERT_WEBHOOK_URL on the server to receive the alerts in a Discord channel.')}</p>
        )}
      </div>
      <div className="px-4 py-3 text-sm">
        <h3 className="font-medium text-ink">{tr('Latest failures')}</h3>
        {state.failures.length === 0 ? (
          <p className="text-muted">{tr('No demo has failed.')}</p>
        ) : (
          <ul className="mt-1 max-h-72 divide-y divide-line overflow-y-auto">
            {state.failures.map((failure, index) => (
              <li key={index} className="py-1.5">
                <p className="flex flex-wrap justify-between gap-x-3">
                  <span className="text-body wrap-anywhere">{failure.fileName}</span>
                  <span className="text-xs text-muted">{new Date(failure.at).toLocaleString(getLocale())}</span>
                </p>
                <p className="text-xs text-bad wrap-anywhere">
                  {failure.reason}
                  {failure.retrying && tr(' (another attempt is planned)')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
