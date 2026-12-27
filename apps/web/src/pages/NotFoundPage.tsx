import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <div className="min-h-screen bg-slate-50 p-8 text-sm text-slate-600">
      This page does not exist.{' '}
      <Link to="/" className="underline">
        Back to home
      </Link>
    </div>
  )
}
