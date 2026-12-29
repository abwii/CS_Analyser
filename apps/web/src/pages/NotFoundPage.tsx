import { Link } from 'react-router-dom'
import { tr } from '../lib/i18n'

export function NotFoundPage() {
  return (
    <div className="mx-auto min-h-screen max-w-xl p-8">
      <div className="card space-y-3 p-6 text-sm text-body">
        <h1>{tr('This page does not exist')}</h1>
        <p>{tr('The link may be old, or cut short.')}</p>
        <Link to="/" className="btn btn-primary">
          {tr('Back to home')}
        </Link>
      </div>
    </div>
  )
}
