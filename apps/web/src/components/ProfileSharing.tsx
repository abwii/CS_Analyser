import { useEffect, useState } from 'react'
import { fetchPlayerAccount, setProfilePublic } from '../api/account'
import { tr } from '../lib/i18n'

/** Lets signed-in players choose who can open their own profile. */
export function ProfileSharing() {
  const [isPublic, setIsPublic] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPlayerAccount()
      .then((account) => {
        if (!cancelled) {
          setIsPublic(account.profilePublic)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load your settings'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  function handleChange(next: boolean) {
    setProfilePublic(next)
      .then(() => {
        setIsPublic(next)
        setError(null)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to save your choice')))
  }

  return (
    <section className="card px-4 py-3 text-sm text-body">
      {isPublic !== null && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={isPublic} onChange={(event) => handleChange(event.target.checked)} />
          {tr('Anyone with the link can see my profile')}
        </label>
      )}
      <p className="text-xs text-muted">
        {tr('Otherwise only you, the teams that have one of your demos and the site administrators can open it.')}
      </p>
      {error && <p className="text-bad">{error}</p>}
    </section>
  )
}
