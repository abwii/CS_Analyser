import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <div className="min-h-screen p-8 text-sm text-body">
      This page does not exist.{' '}
      <Link to="/" className="underline">
        Back to home
      </Link>
    </div>
  )
}
