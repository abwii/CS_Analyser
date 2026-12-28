import { useEffect, useState } from 'react'
import { fetchPlayerPositions } from '../api/players'
import { MapCanvas } from './MapCanvas'
import { HEATMAP_COLOR_STEPS } from '../lib/heatmap'
import type { PlayerPositions, Side } from '../types'

const SIDES: { value: Side | ''; label: string }[] = [
  { value: '', label: 'Both sides' },
  { value: 't', label: 'T side' },
  { value: 'ct', label: 'CT side' },
]

export function PositionsPanel({ playerId }: { playerId: string }) {
  const [mapName, setMapName] = useState('')
  const [side, setSide] = useState<Side | ''>('')
  const [positions, setPositions] = useState<PlayerPositions | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [heatmap, setHeatmap] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchPlayerPositions(playerId, mapName, side)
      .then((data) => {
        if (!cancelled) {
          setPositions(data)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load positions')
        }
      })
    return () => {
      cancelled = true
    }
  }, [playerId, mapName, side])

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Position samples</h2>
        {positions && positions.maps.length > 0 && (
          <div className="flex flex-wrap gap-2 text-xs text-slate-700">
            <select
              aria-label="Map"
              value={positions.map.name}
              onChange={(event) => setMapName(event.target.value)}
              className="rounded border border-slate-300 bg-white px-2 py-1"
            >
              {positions.maps.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <select
              aria-label="Side"
              value={side}
              onChange={(event) => setSide(event.target.value as Side | '')}
              className="rounded border border-slate-300 bg-white px-2 py-1"
            >
              {SIDES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setHeatmap((current) => !current)}
              className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-50"
            >
              {heatmap ? 'Show points' : 'Show heatmap'}
            </button>
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && !positions && <p className="text-sm text-slate-400">Loading positions</p>}
      {positions && positions.maps.length === 0 && <p className="text-sm text-slate-400">No position recorded for this player</p>}

      {positions && positions.maps.length > 0 && (
        <MapCanvas
          mapImageUrl={positions.map.imageUrl || '/placeholder-map.svg'}
          bounds={positions.map.bounds}
          points={positions.points}
          heatmap={heatmap}
        />
      )}

      {heatmap && (
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span>Less</span>
          <span
            className="h-2 w-32 rounded-full"
            style={{ background: `linear-gradient(to right, ${HEATMAP_COLOR_STEPS.join(', ')})` }}
          />
          <span>More</span>
        </div>
      )}
    </section>
  )
}
