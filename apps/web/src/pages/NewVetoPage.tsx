import { useState } from 'react'
import { Link } from 'react-router-dom'
import { createVetoChallenge, vetoPath } from '../api/veto'
import { VETO_FORMATS, VETO_ORDERS } from '../lib/vetoOrders'
import type { VetoChallenge, VetoFormat, VetoOrder } from '../types'
import { tr } from '../lib/i18n'

const MAX_TEAM_NAME_LENGTH = 40

export function NewVetoPage() {
  const [format, setFormat] = useState<VetoFormat>('BO1')
  const [order, setOrder] = useState<VetoOrder>('esl')
  const [teamA, setTeamA] = useState('')
  const [teamB, setTeamB] = useState('')
  const [challenge, setChallenge] = useState<VetoChallenge | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    createVetoChallenge({ format, order, teamA: teamA.trim(), teamB: teamB.trim() })
      .then(setChallenge)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to create the veto')))
  }

  const inviteUrl = challenge ? window.location.origin + vetoPath(challenge.sessionId, challenge.teamBToken) : ''

  function handleCopy() {
    navigator.clipboard
      .writeText(inviteUrl)
      .then(() => setCopied(true))
      .catch(() => setError(tr('could not copy, select the link and copy it manually')))
  }

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-xl space-y-6">
        <header>
          <h1>{tr('Map veto')}</h1>
          <p className="text-sm text-muted">{tr('Create a veto and send the other captain their link. No account needed.')}</p>
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}

        {challenge ? (
          <div className="space-y-4 card p-4">
            <label className="block text-sm text-body">
              {tr('Link for {teamB}', { teamB: teamB.trim() })}
              <input
                readOnly
                value={inviteUrl}
                onFocus={(event) => event.target.select()}
                className="mt-1 w-full field"
              />
            </label>
            <p className="text-xs text-muted">{tr('Whoever opens this link plays for {teamB}. It works for 4 hours.', { teamB: teamB.trim() })}</p>
            <div className="flex gap-2">
              <button type="button" onClick={handleCopy} className="btn">
                {copied ? tr('Copied') : tr('Copy link')}
              </button>
              <Link
                to={vetoPath(challenge.sessionId, challenge.teamAToken)}
                className="btn btn-primary"
              >
                {tr('Enter as {teamA}', { teamA: teamA.trim() })}
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 card p-4">
            {[
              { id: 'team-a', label: tr('Your team (starts)'), value: teamA, onChange: setTeamA },
              { id: 'team-b', label: tr('Opponent'), value: teamB, onChange: setTeamB },
            ].map((field) => (
              <label key={field.id} htmlFor={field.id} className="block text-sm text-body">
                {field.label}
                <input
                  id={field.id}
                  value={field.value}
                  maxLength={MAX_TEAM_NAME_LENGTH}
                  onChange={(event) => field.onChange(event.target.value)}
                  className="mt-1 w-full field"
                />
              </label>
            ))}
            <fieldset className="flex gap-4 text-sm text-body">
              <legend className="mb-1">{tr('Format')}</legend>
              {VETO_FORMATS.map((option) => (
                <label key={option} className="flex items-center gap-2">
                  <input type="radio" name="format" checked={format === option} onChange={() => setFormat(option)} />
                  {option}
                </label>
              ))}
            </fieldset>
            {format === 'BO1' && (
              <label className="block text-sm text-body">
                {tr('Order of bans')}
                <select
                  value={order}
                  onChange={(event) => setOrder(event.target.value as VetoOrder)}
                  className="mt-1 block w-full field"
                >
                  {VETO_ORDERS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="submit"
              disabled={!teamA.trim() || !teamB.trim()}
              className="btn btn-primary"
            >
              {tr('Create veto')}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
