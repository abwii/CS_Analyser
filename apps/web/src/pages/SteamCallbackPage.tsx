import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PageError, PageLoading } from '../components/PageState'
import { getSteamId, setSteamToken } from '../lib/auth'
import { takeReturnPath } from '../lib/returnPath'
import { tr } from '../lib/i18n'

export function SteamCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const token = searchParams.get('token')
    if (!token) {
      setError(tr('Steam login failed: no token received'))
      return
    }

    setSteamToken(token)
    if (!getSteamId()) {
      setError(tr('Steam login failed: could not read steamId from token'))
      return
    }

    navigate(takeReturnPath() ?? '/', { replace: true })
  }, [searchParams, navigate])

  if (error) {
    return <PageError message={error} />
  }

  return <PageLoading label={tr('Signing in with Steam')} />
}
