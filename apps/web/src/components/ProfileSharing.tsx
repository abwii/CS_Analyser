import { useEffect, useState } from 'react'
import { fetchPlayerAccount, setProfilePublic } from '../api/account'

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
          setError(err instanceof Error ? err.message : 'failed to load your settings')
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
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to save your choice'))
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
      {isPublic !== null && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={isPublic} onChange={(event) => handleChange(event.target.checked)} />
          Anyone with the link can see my profile
        </label>
      )}
      <p className="text-xs text-slate-400">
        Otherwise only you, the teams that have one of your demos and the site administrators can open it.
      </p>
      {error && <p className="text-red-600">{error}</p>}
    </section>
  )
}
