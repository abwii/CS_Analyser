import { Link } from 'react-router-dom'
import { tr } from '../lib/i18n'

/** A whole page that waits for its data. */
export function PageLoading({ label }: { label: string }) {
  return (
    <div role="status" className="mx-auto max-w-5xl space-y-4 p-8">
      <p className="text-sm text-muted">{label}</p>
      <div aria-hidden className="space-y-3">
        <div className="h-8 w-1/3 animate-pulse rounded bg-line" />
        <div className="h-28 animate-pulse rounded-lg bg-line" />
        <div className="h-28 animate-pulse rounded-lg bg-line" />
      </div>
    </div>
  )
}

/** A whole page that could not be shown, with what to do next. */
export function PageError({ message }: { message: string }) {
  return (
    <div role="alert" className="mx-auto max-w-xl p-8">
      <div className="card space-y-3 p-6 text-sm">
        <h1>{tr('This page could not be shown')}</h1>
        <p className="text-bad">{message}</p>
        <p className="flex flex-wrap gap-2">
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary">
            {tr('Try again')}
          </button>
          <Link to="/" className="btn">
            {tr('Back to home')}
          </Link>
        </p>
      </div>
    </div>
  )
}
