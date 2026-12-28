import { useState } from 'react'
import { parseSteamIds } from '../lib/steamId'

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
      setError(`Not a SteamID64 or a steamcommunity.com/profiles link: ${invalid.join(', ')}`)
      return
    }
    onSubmit(name.trim(), ids)
      .then(() => {
        setName('')
        setMembersText('')
        setError(null)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to save the team'))
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
      <h3 className="font-medium text-slate-800">{title}</h3>
      <label className="block">
        Name
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="mt-1 block w-full rounded border border-slate-300 px-3 py-1.5"
        />
      </label>
      <label className="block">
        Players, one SteamID64 or Steam profile link per line
        <textarea
          rows={5}
          value={membersText}
          onChange={(event) => setMembersText(event.target.value)}
          className="mt-1 block w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-xs"
          placeholder="76561198000000001"
        />
      </label>
      <p className="text-xs text-slate-400">With at least 3 of them on a side, the team is recognised in a demo by itself.</p>
      {error && <p className="text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={!name.trim()} className="rounded bg-slate-900 px-4 py-1.5 font-medium text-white disabled:opacity-40">
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded border border-slate-300 px-4 py-1.5 text-slate-700">
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
