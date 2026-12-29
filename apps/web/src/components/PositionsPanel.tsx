import { useEffect, useState } from 'react'
import { fetchPlayerPositions } from '../api/players'
import { MapCanvas } from './MapCanvas'
import { HEATMAP_COLOR_STEPS } from '../lib/heatmap'
import { formatMapName } from '../lib/rounds'
import type { PlayerPositions, RoundPeriod, Side } from '../types'
import { tr } from '../lib/i18n'

const SIDES: { value: Side | ''; label: string }[] = [
  { value: '', label: tr('Both sides') },
  { value: 't', label: tr('T side') },
  { value: 'ct', label: tr('CT side') },
]

const PERIODS: { label: string; period: RoundPeriod }[] = [
  { label: tr('Whole round'), period: {} },
  { label: '0-15 s', period: { from: 0, to: 15 } },
  { label: '15-30 s', period: { from: 15, to: 30 } },
  { label: '30-60 s', period: { from: 30, to: 60 } },
  { label: tr('After 60 s'), period: { from: 60 } },
]

export function PositionsPanel({ playerId }: { playerId: string }) {
  const [mapName, setMapName] = useState('')
  const [side, setSide] = useState<Side | ''>('')
  const [periodIndex, setPeriodIndex] = useState(0)
  const [positions, setPositions] = useState<PlayerPositions | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [heatmap, setHeatmap] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchPlayerPositions(playerId, mapName, side, PERIODS[periodIndex].period)
      .then((data) => {
        if (!cancelled) {
          setPositions(data)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load positions'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [playerId, mapName, side, periodIndex])

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="block-title">{tr('Position samples')}</h2>
        {positions && positions.maps.length > 0 && (
          <div className="flex flex-wrap gap-2 text-xs text-body">
            <select
              aria-label={tr('Map')}
              value={positions.map.name}
              onChange={(event) => setMapName(event.target.value)}
              className="field"
            >
              {positions.maps.map((name) => (
                <option key={name} value={name}>
                  {formatMapName(name)}
                </option>
              ))}
            </select>
            <select
              aria-label={tr('Side')}
              value={side}
              onChange={(event) => setSide(event.target.value as Side | '')}
              className="field"
            >
              {SIDES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              aria-label={tr('Time in the round')}
              value={periodIndex}
              onChange={(event) => setPeriodIndex(Number(event.target.value))}
              className="field"
            >
              {PERIODS.map((option, index) => (
                <option key={option.label} value={index}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setHeatmap((current) => !current)}
              className="btn"
            >
              {heatmap ? tr('Show points') : tr('Show heatmap')}
            </button>
          </div>
        )}
      </div>

      {error && <p className="text-sm text-bad">{error}</p>}
      {!error && !positions && <p className="text-sm text-muted">{tr('Loading positions')}</p>}
      {positions && positions.maps.length === 0 && <p className="text-sm text-muted">{tr('No position recorded for this player')}</p>}

      {positions && positions.maps.length > 0 && (
        <MapCanvas
          mapImageUrl={positions.map.imageUrl || '/placeholder-map.svg'}
          bounds={positions.map.bounds}
          points={positions.points}
          heatmap={heatmap}
        />
      )}

      {positions && positions.maps.length > 0 && positions.points.length === 0 && (
        <p className="text-sm text-muted">{tr('No sample for these filters. Older demos need to be reprocessed to be filtered by time.')}</p>
      )}

      {heatmap && (
        <div className="flex items-center gap-2 text-xs text-muted">
          <span>{tr('Less')}</span>
          <span
            className="h-2 w-32 rounded-full"
            style={{ background: `linear-gradient(to right, ${HEATMAP_COLOR_STEPS.join(', ')})` }}
          />
          <span>{tr('More')}</span>
        </div>
      )}
    </section>
  )
}
