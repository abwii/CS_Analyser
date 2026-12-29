import { useEffect, useState } from 'react'
import { fetchStorageUsage } from '../api/storage'
import { formatFileSize } from '../lib/fileSize'
import type { StorageUsage } from '../types'
import { tr, trCount } from '../lib/i18n'

/** What the files take, and how long the original demos are kept. */
export function StoragePanel() {
  const [usage, setUsage] = useState<StorageUsage | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchStorageUsage()
      .then((data) => !cancelled && setUsage(data))
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the storage')))
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <p role="alert" className="text-sm text-bad">
        {error}
      </p>
    )
  }
  if (!usage) {
    return <p className="text-sm text-muted">{tr('Measuring the storage')}</p>
  }
  const rooms = [
    { label: tr('Original demos'), ...usage.demos },
    { label: tr('Replays'), ...usage.replays },
    { label: tr('Map images'), ...usage.images },
  ]
  return (
    <div className="card space-y-3 px-4 py-3">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {rooms.map((room) => (
          <div key={room.label}>
            <dt className="text-xs text-muted">{room.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums text-ink">{formatFileSize(room.bytes)}</dd>
            <dd className="text-xs text-muted">
              {trCount(room.files, '{count} file', '{count} files')}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-body">
        {usage.days === 0
          ? tr('Original demos are kept until someone deletes them. Set DEMO_RETENTION_DAYS on the server to remove them after a while: only processing a demo again needs them.')
          : tr('Original demos are removed after {days} days. Stats and replays stay.', { days: usage.days })}
        {usage.removed > 0 && ` ${trCount(usage.removed, '1 was removed so far.', '{count} were removed so far.')}`}
      </p>
    </div>
  )
}
