import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createUploadToken, deleteUploadToken, fetchUploadTokens } from '../api/uploadTokens'
import { MATCH_TYPE_LABELS, MATCH_TYPES } from '../lib/matchTypes'
import type { MatchType, Team, UploadToken } from '../types'
import { getLocale, tr } from '../lib/i18n'

const DOWNLOAD_URL = 'https://github.com/abwii/CS_Analyser/releases'

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : tr('something went wrong')
}

/** Sets up the program that sends the demos of a folder by itself. */
export function FolderSenderPanel({ teams }: { teams: Team[] }) {
  const [tokens, setTokens] = useState<UploadToken[]>([])
  const [name, setName] = useState('')
  const [chosenTeamId, setChosenTeamId] = useState<string | null>(null)
  const [matchType, setMatchType] = useState<MatchType>('official')
  const [code, setCode] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const teamId = chosenTeamId ?? teams[0]?.id ?? ''

  useEffect(() => {
    let cancelled = false
    fetchUploadTokens()
      .then((data) => !cancelled && setTokens(data))
      .catch((err: unknown) => !cancelled && setError(messageOf(err)))
    return () => {
      cancelled = true
    }
  }, [])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      setTokens(await fetchUploadTokens())
    } catch (err: unknown) {
      setError(messageOf(err))
    }
    setBusy(false)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      setCode(await createUploadToken(name, teamId, matchType))
      setCopied(false)
      setName('')
    })
  }

  function handleCopy() {
    navigator.clipboard
      .writeText(code ?? '')
      .then(() => setCopied(true))
      .catch(() => setError(tr('the code could not be copied, select it instead')))
  }

  function handleRevoke(token: UploadToken) {
    if (window.confirm(tr('Stop {name} from sending demos? The demos already sent stay.', { name: token.name }))) {
      void run(() => deleteUploadToken(token.id))
    }
  }

  return (
    <details className="card">
      <summary className="cursor-pointer px-4 py-3 text-ink">
        <span className="block-title">{tr('Send a folder automatically')}</span>
        <span className="block text-xs text-muted">{tr('A small program on your computer watches a folder and sends each new demo.')}</span>
      </summary>
      <div className="space-y-4 border-t border-line px-4 py-3 text-sm text-body">
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" className="underline">
              {tr('Download folder-sender')}
            </a>{' '}
            {tr('for your computer.')}
          </li>
          <li>{tr('Create a connection code below.')}</li>
          <li>{tr('Open the program, paste the code and give the folder where your demos arrive.')}</li>
        </ol>
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
          <label>
            <span className="block text-xs text-muted">{tr('Computer')}</span>
            <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={60} placeholder={tr('Game PC')} className="field" />
          </label>
          <label>
            <span className="block text-xs text-muted">{tr('Demos are for')}</span>
            <select value={teamId} onChange={(event) => setChosenTeamId(event.target.value)} className="field">
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs text-muted">{tr('Added as')}</span>
            <select value={matchType} onChange={(event) => setMatchType(event.target.value as MatchType)} className="field">
              {MATCH_TYPES.map((type) => (
                <option key={type} value={type}>
                  {MATCH_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy} className="btn btn-primary">
            {tr('Create a code')}
          </button>
        </form>
        {code && (
          <div role="status" className="space-y-2 rounded-md border border-good-line bg-good-soft px-3 py-2">
            <p className="text-good">{tr('Copy this code now: it is not shown again.')}</p>
            <code className="block break-all text-ink">{code}</code>
            <button type="button" onClick={handleCopy} className="btn btn-sm">
              {copied ? tr('Copied') : tr('Copy')}
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
        {tokens.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center justify-between gap-4 py-2">
                <div>
                  <p className="text-ink">{token.name}</p>
                  <p className="text-xs text-muted">
                    {token.teamName}, {MATCH_TYPE_LABELS[token.matchType]}.{' '}
                    {token.lastUsedAt ? tr('Last seen {date}', { date: new Date(token.lastUsedAt).toLocaleString(getLocale()) }) : tr('Never used')}
                  </p>
                </div>
                <button type="button" disabled={busy} onClick={() => handleRevoke(token)} className="btn btn-sm btn-danger">
                  {tr('Revoke')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">{tr('A code can only send demos to this team. Whoever has it cannot read them.')}</p>
      </div>
    </details>
  )
}
