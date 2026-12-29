import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { login, steamLoginUrl } from '../api/auth'
import { setToken } from '../lib/auth'
import { tr } from '../lib/i18n'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [searchParams] = useSearchParams()
  const [error, setError] = useState<string | null>(
    searchParams.get('error') === 'steam' ? tr('Steam login failed, please try again') : null,
  )
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const response = await login({ email, password })
      setToken(response.token)
      navigate('/admin', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('Login failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="w-full max-w-md card p-8 shadow-sm">
        <h1>{tr('Sign In')}</h1>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-body" htmlFor="email">
              {tr('Email')}
            </label>
            <input
              id="email"
              type="email"
              className="w-full field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          
          <div>
            <label className="mb-1 block text-sm font-medium text-body" htmlFor="password">
              {tr('Password')}
            </label>
            <input
              id="password"
              type="password"
              className="w-full field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {error && <p className="text-sm text-bad">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full btn btn-primary"
          >
            {loading ? tr('Signing in...') : tr('Sign in')}
          </button>
        </form>

        <div className="mt-6 border-t border-line pt-6 text-center">
          <p className="mb-3 text-xs text-muted">{tr('Just want to look up your own stats?')}</p>
          <a
            href={steamLoginUrl()}
            className="inline-block w-full btn"
          >
            {tr('Sign in with Steam')}
          </a>
        </div>
      </div>
    </div>
  )
}
