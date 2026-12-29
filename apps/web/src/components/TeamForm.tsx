import { useState } from 'react'
import { parseSteamIds } from '../lib/steamId'
import { tr } from '../lib/i18n'

interface TeamFormProps {
  title: string
  initialName?: string
  initialMembers?: string[]
  submitLabel: string
  onSubmit: (name: string, members: string[]) => Promise<void>
  onCancel?: () => void
}

export function TeamForm({ title, initialName = '', initialMembers = [], submitLabel, onSubmit, onCancel }: TeamFormProps) {
  const [name, setName] = useState(initialName)
  const [membersText, setMembersText] = useState(initialMembers.join('\n'))
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const { ids, invalid } = parseSteamIds(membersText)
    if (invalid.length > 0) {
      setError(tr('Not a SteamID64 or a steamcommunity.com/profiles link: {list}', { list: invalid.join(', ') }))
      return
    }
    onSubmit(name.trim(), ids)
      .then(() => {
        setName('')
        setMembersText('')
        setError(null)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to save the team')))
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 card p-4 text-sm text-body">
      <h3 className="font-medium text-ink">{title}</h3>
      <label className="block">
        {tr('Name')}
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="mt-1 block w-full field"
        />
      </label>
      <label className="block">
        {tr('Players, one SteamID64 or Steam profile link per line')}
        <textarea
          rows={5}
          value={membersText}
          onChange={(event) => setMembersText(event.target.value)}
          className="mt-1 block w-full font-mono field field-sm"
          placeholder="76561198000000001"
        />
      </label>
      <p className="text-xs text-muted">{tr('With at least 3 of them on a side, the team is recognised in a demo by itself.')}</p>
      {error && <p className="text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={!name.trim()} className="btn btn-primary">
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn">
            {tr('Cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
