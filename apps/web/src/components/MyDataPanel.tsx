import { useEffect, useState } from 'react'
import { eraseMyData, fetchMyData, fetchPlayerAccount, showMeAgain } from '../api/account'
import { clearSteamToken } from '../lib/auth'
import { tr } from '../lib/i18n'

const FILE_NAME = 'cs-analyser-data.json'

function save(content: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(content)
  link.download = FILE_NAME
  link.click()
  URL.revokeObjectURL(link.href)
}

/** Lets players take their data away, or erase it. */
export function MyDataPanel() {
  const [erased, setErased] = useState(false)
  const [asking, setAsking] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState<'export' | 'erase' | 'show' | null>(null)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPlayerAccount()
      .then((account) => !cancelled && setErased(account.erased))
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load your account')))
    return () => {
      cancelled = true
    }
  }, [])

  async function run(action: 'export' | 'erase' | 'show', work: () => Promise<void>) {
    setBusy(action)
    setError(null)
    try {
      await work()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tr('something went wrong'))
    }
    setBusy(null)
  }

  if (done) {
    return (
      <section role="status" className="card px-4 py-3 text-sm text-body">
        <p>{tr('Your data was erased, and you are signed out.')}</p>
        {/* A full load, so that nothing of the account stays on the page. */}
        <a href="/" className="underline">
          {tr('Go to the home page')}
        </a>
      </section>
    )
  }

  return (
    <section className="card space-y-3 px-4 py-3 text-sm text-body">
      <div>
        <h2 className="block-title">{tr('My data')}</h2>
        <p className="text-xs text-muted">{tr('Everything stored about you: account, notes, stats, positions, kills and grenades.')}</p>
      </div>
      {erased && (
        <div className="space-y-2 rounded-md border border-warn-line bg-warn-soft px-3 py-2">
          <p className="text-warn">{tr('You erased your data: the demos sent since then do not show you.')}</p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run('show', async () => {
                await showMeAgain()
                setErased(false)
              })
            }
            className="btn btn-sm"
          >
            {tr('Show me again in the next demos')}
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy !== null} onClick={() => void run('export', async () => save(await fetchMyData()))} className="btn">
          {busy === 'export' ? tr('Gathering your data') : tr('Download my data')}
        </button>
        {!asking && (
          <button type="button" disabled={busy !== null} onClick={() => setAsking(true)} className="btn btn-danger">
            {tr('Erase my data')}
          </button>
        )}
      </div>
      {asking && (
        <div className="space-y-3 rounded-md border border-bad-line bg-bad-soft px-3 py-3">
          <ul className="list-disc space-y-1 pl-5">
            <li>{tr('Your account, your goals and the notes you wrote are deleted. You leave your teams.')}</li>
            <li>{tr('A team without any other captain goes to its coach, or to its oldest member. A team where you are alone is deleted.')}</li>
            <li>{tr('In the matches you played, a number replaces your name and SteamID. The stats of the others do not change.')}</li>
            <li>{tr('The original files of these matches are deleted. Demos sent later do not show you either.')}</li>
          </ul>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />{tr('I understand that this cannot be undone')}
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!understood || busy !== null}
              onClick={() =>
                void run('erase', async () => {
                  await eraseMyData()
                  clearSteamToken()
                  setDone(true)
                })
              }
              className="btn btn-danger"
            >
              {busy === 'erase' ? tr('Erasing, this can take a minute') : tr('Erase everything')}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setAsking(false)
                setUnderstood(false)
              }}
              className="btn"
            >
              {tr('Cancel')}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}
    </section>
  )
}
