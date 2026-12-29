import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { deleteDiscord, fetchDiscord, saveDiscord, testDiscord } from '../api/discord'
import type { DiscordChoice } from '../api/discord'
import type { DiscordSettings } from '../types'
import { tr } from '../lib/i18n'

const MESSAGES: { key: keyof DiscordChoice; label: string; help: string }[] = [
  { key: 'demos', label: tr('A demo is ready'), help: tr('The score, up to three things that stand out and the link') },
  { key: 'matches', label: tr('A match is coming'), help: tr('The day before, with its preparation and the notes left to review') },
  { key: 'notes', label: tr('Notes to review'), help: tr('How many are left, on Monday') },
]

/** Lets the captain send news of the team to a Discord channel. */
export function DiscordPanel({ teamId }: { teamId: string }) {
  const [settings, setSettings] = useState<DiscordSettings | null>(null)
  const [address, setAddress] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchDiscord(teamId)
      .then((data) => !cancelled && setSettings(data))
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the messages')))
    return () => {
      cancelled = true
    }
  }, [teamId])

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      await action()
      setStatus(done)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tr('something went wrong'))
    }
    // A test can find out that Discord refuses the webhook, or accepts it again.
    await fetchDiscord(teamId)
      .then((data) => setSettings((shown) => (shown ? { ...shown, configured: data.configured, refused: data.refused } : data)))
      .catch(() => undefined)
    setBusy(false)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!settings) {
      return
    }
    const { demos, matches, notes } = settings
    void run(async () => {
      await saveDiscord(teamId, address.trim(), { demos, matches, notes })
      setAddress('')
    }, tr('Saved.'))
  }

  function handleRemove() {
    if (window.confirm(tr('Stop the messages and forget the webhook?'))) {
      void run(() => deleteDiscord(teamId), tr('Removed. Nothing more is sent.'))
    }
  }

  return (
    <section className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="block-title">{tr('Messages on Discord')}</h2>
        <p className="text-xs text-muted">{tr('Everyone in the channel reads them, so choose one that only your team can open.')}</p>
      </div>
      {settings && (
        <form onSubmit={handleSubmit} className="space-y-4 px-4 py-3 text-sm text-body">
          {settings.refused && (
            <p role="alert" className="rounded-md border border-warn-line bg-warn-soft px-3 py-2 text-warn">
              {tr('Discord no longer accepts this webhook. Nothing is sent until you give another one.')}
            </p>
          )}
          <label className="block">
            {settings.configured ? tr('Replace the webhook') : tr('Address of the webhook')}
            <input
              type="url"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              required={!settings.configured}
              placeholder={settings.configured ? tr('Already set, leave empty to keep it') : 'https://discord.com/api/webhooks/…'}
              autoComplete="off"
              className="mt-1 block w-full field"
            />
            <span className="mt-1 block text-xs text-muted">
              {tr('In Discord: settings of the channel, Integrations, Webhooks, New webhook, Copy webhook URL. It is never shown here again.')}
            </span>
          </label>
          <fieldset className="space-y-2">
            <legend className="mb-1 font-medium text-ink">{tr('What to send')}</legend>
            {MESSAGES.map(({ key, label, help }) => (
              <label key={key} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={settings[key]}
                  onChange={(event) => setSettings({ ...settings, [key]: event.target.checked })}
                  className="mt-1"
                />
                <span>
                  <span className="text-ink">{label}</span>
                  <span className="block text-xs text-muted">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className="btn btn-primary">
              {tr('Save')}
            </button>
            {settings.configured && (
              <>
                <button type="button" disabled={busy} onClick={() => void run(() => testDiscord(teamId), tr('Sent. Look at your channel.'))} className="btn">
                  {tr('Send a test')}
                </button>
                <button type="button" disabled={busy} onClick={handleRemove} className="btn btn-danger">
                  {tr('Remove')}
                </button>
              </>
            )}
          </div>
        </form>
      )}
      <p role="status" className={status ? 'px-4 pb-3 text-sm text-good' : 'sr-only'}>
        {status}
      </p>
      {error && (
        <p role="alert" className="px-4 pb-3 text-sm text-bad">
          {error}
        </p>
      )}
    </section>
  )
}
