import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchPractice } from '../api/strats'
import { GRENADE_LABELS, formatCallout } from '../lib/rounds'
import type { Practice, Strat } from '../types'
import { CopyCommand } from './CopyCommand'
import { tr } from '../lib/i18n'

function download({ fileName, file }: Practice) {
  const url = URL.createObjectURL(new Blob([file], { type: 'text/plain' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

function Key({ children }: { children: string }) {
  return <kbd className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-sans text-xs font-medium text-ink uppercase">{children}</kbd>
}

/** The file that sets a local server up for a strat, and how to use it. */
export function PracticeExport({ teamId, strat }: { teamId: string; strat: Strat }) {
  const [practice, setPractice] = useState<Practice | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPractice(teamId, strat.id).then(
      (loaded) => !cancelled && setPractice(loaded),
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to write the file')),
    )
    return () => {
      cancelled = true
    }
    // The strat is another object after each change.
  }, [teamId, strat])

  if (!practice) {
    return <p className={`text-xs ${error ? 'text-bad' : 'text-muted'}`}>{error ?? tr('Writing the file')}</p>
  }
  const unknown = practice.roles.some((role) => role.grenades.some((grenade) => !grenade.key))

  return (
    <section aria-label={tr('Repeat it on a server')} className="space-y-3 rounded border border-line p-4 text-sm text-body">
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          {tr('Everyone puts this file in the')}{' '}<code className="text-xs">game/csgo/cfg</code>{' '}{tr('folder of Counter-Strike.')}{' '}
          <button type="button" onClick={() => download(practice)} className="btn btn-sm btn-primary ml-1">
            {tr('Download {fileName}', { fileName: practice.fileName })}
          </button>
        </li>
        <li>
          {tr('One player opens a practice game on the map and the others join. In the console, each one types:')}
          <CopyCommand command={practice.command} className="mt-1 max-w-sm" />
        </li>
        <li>{tr('Then the command of their role. It gives them these keys, and they can change role at any time.')}</li>
      </ol>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {practice.roles.map((role) => (
          <div key={role.command} className="card p-3 text-xs">
            <h4 className="flex items-baseline justify-between gap-2 text-sm font-medium text-ink">
              {role.name} <code className="text-xs font-normal text-muted">{role.command}</code>
            </h4>
            <ul className="mt-1.5 space-y-1.5">
              {role.place && (
                <li>
                  <Key>{practice.placeKey}</Key>{' '}{tr('Go to {place}', { place: formatCallout(role.place) })}
                </li>
              )}
              {role.grenades.map((grenade, index) => (
                <li key={index} className={grenade.key ? '' : 'text-muted'}>
                  {grenade.key && <Key>{grenade.key}</Key>} {GRENADE_LABELS[grenade.kind]} {formatCallout(grenade.place)}
                  {grenade.how && <span className="text-muted">, {grenade.how}</span>}
                  {!grenade.key && tr(', no key')}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">
        <Key>{practice.rethrowKey}</Key>{' '}{tr('throws the last grenade again. The file replaces what you had on these keys: note it down first if you use them.')}
        {unknown && (
          <>
            {' '}
            {tr('A grenade without a key has no known place to stand on: add it from the')}{' '}
            <Link to={`/teams/${teamId}/grenades/${strat.mapName}`} className="underline">
              {tr('grenade library')}
            </Link>
            .
          </>
        )}
      </p>
    </section>
  )
}
