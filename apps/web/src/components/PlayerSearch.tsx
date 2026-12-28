import { useEffect, useState } from 'react'
import { searchPlayers } from '../api/players'
import { parseSteamId } from '../lib/steamId'
import type { PlayerSearchResult } from '../types'

const MIN_LENGTH = 2
const DEBOUNCE_MS = 250

interface PlayerSearchProps {
  placeholder: string
  onSelect: (playerId: string) => void
}

/** Finds a player by nickname, or opens the SteamID64 or profile URL typed in. */
export function PlayerSearch({ placeholder, onSelect }: PlayerSearchProps) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<PlayerSearchResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setResults(null)
    setError(null)
    const query = text.trim()
    if (query.length < MIN_LENGTH || parseSteamId(query)) {
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      searchPlayers(query)
        .then((data) => {
          if (!cancelled) {
            setResults(data)
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'search failed')
          }
        })
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [text])

  function select(playerId: string) {
    setText('')
    onSelect(playerId)
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const playerId = parseSteamId(text) ?? results?.[0]?.playerId
    if (playerId) {
      select(playerId)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="relative">
      <input
        type="search"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-56 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
      />
      {(results || error) && (
        <ul className="absolute z-10 mt-1 w-56 rounded border border-slate-200 bg-white text-xs shadow">
          {error && <li className="px-2 py-1 text-red-600">{error}</li>}
          {results?.length === 0 && <li className="px-2 py-1 text-slate-500">No player you can see has this name</li>}
          {results?.map((player) => (
            <li key={player.playerId}>
              <button
                type="button"
                onClick={() => select(player.playerId)}
                className="w-full px-2 py-1 text-left text-slate-800 hover:bg-slate-100"
              >
                {player.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
