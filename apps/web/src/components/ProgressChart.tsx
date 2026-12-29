import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatStatistic } from '../lib/progress'
import { replayPath } from '../lib/replay'
import { formatMapName } from '../lib/rounds'
import type { Goal, Statistic, StatisticPoint } from '../types'
import { getLocale, tr } from '../lib/i18n'

const WIDTH = 320
const HEIGHT = 120
const LEFT = 40
const RIGHT = 12
const TOP = 10
const BOTTOM = 10

const SERIES = [
  { name: tr('Officials'), color: 'var(--color-side-ct)', keep: (point: StatisticPoint) => point.matchType === 'official' },
  { name: tr('Practice'), color: 'var(--color-side-t)', keep: (point: StatisticPoint) => point.matchType !== 'official' },
]

export function ProgressLegend() {
  return (
    <p className="flex gap-4 text-xs text-body">
      {SERIES.map(({ name, color }) => (
        <span key={name} className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-4 rounded" style={{ backgroundColor: color }} />
          {name}
        </span>
      ))}
    </p>
  )
}

/** A round number at or above the value, so that the axis reads well. */
function niceMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value || 1))
  return [1, 2, 2.5, 5, 10].map((step) => step * power).find((candidate) => candidate >= value) ?? value
}

/** A statistic match after match, officials and practice apart. */
export function ProgressChart({ statistic, label, goal }: { statistic: Statistic; label: string; goal?: Goal }) {
  const [active, setActive] = useState<number | null>(null)
  const { points, unit } = statistic
  const max = unit === '%' ? 100 : niceMax(Math.max(...points.map((point) => point.value), goal?.target ?? 0))
  const x = (index: number) => LEFT + (points.length === 1 ? 0.5 : index / (points.length - 1)) * (WIDTH - LEFT - RIGHT)
  const y = (value: number) => TOP + (1 - Math.min(value, max) / max) * (HEIGHT - TOP - BOTTOM)
  const shown = active === null ? null : points[active]

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full touch-pan-y"
        role="img"
        tabIndex={0}
        aria-label={tr('{label}, match after match. {list}', { label, list: points.map((point) => `${new Date(point.playedAt).toLocaleDateString(getLocale())}: ${formatStatistic(point.value, unit)}`).join('. ') })}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          const at = ((event.clientX - box.left) / box.width) * WIDTH
          setActive(points.reduce((closest, _, index) => (Math.abs(x(index) - at) < Math.abs(x(closest) - at) ? index : closest), 0))
        }}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
          if (step) {
            event.preventDefault()
            setActive((current) => Math.max(0, Math.min(points.length - 1, current === null ? points.length - 1 : current + step)))
          }
        }}
      >
        {[0, max / 2, max].map((tick) => (
          <g key={tick}>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" />
            <text x={LEFT - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--color-muted)">
              {formatStatistic(tick, unit)}
            </text>
          </g>
        ))}
        {goal && (
          <g>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(goal.target)} y2={y(goal.target)} stroke="var(--color-body)" strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={WIDTH - RIGHT} y={y(goal.target) + (y(goal.target) < TOP + 12 ? 12 : -4)} textAnchor="end" fontSize={10} fill="var(--color-body)">
              {tr('Goal {target}', { target: formatStatistic(goal.target, unit) })}
            </text>
          </g>
        )}
        {shown && active !== null && <line x1={x(active)} x2={x(active)} y1={TOP} y2={HEIGHT - BOTTOM} stroke="var(--color-muted)" />}
        {SERIES.map(({ name, color, keep }) => {
          const own = points.flatMap((point, index) => (keep(point) ? [{ index, point }] : []))
          return (
            <g key={name}>
              <polyline
                points={own.map(({ index, point }) => `${x(index)},${y(point.value)}`).join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {own.map(({ index, point }) => (
                <circle key={index} cx={x(index)} cy={y(point.value)} r={4} fill={color} stroke="var(--color-surface)" strokeWidth={2} />
              ))}
            </g>
          )
        })}
      </svg>
      {shown && active !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-max rounded border border-line bg-surface px-2 py-1 text-xs text-body shadow"
          style={x(active) > WIDTH / 2 ? { right: `${100 - (x(active) / WIDTH) * 100 + 3}%` } : { left: `${(x(active) / WIDTH) * 100 + 3}%` }}
        >
          <p className="font-medium text-ink">{formatStatistic(shown.value, unit)}</p>
          <p>
            {formatMapName(shown.mapName)}, {new Date(shown.playedAt).toLocaleDateString(getLocale())}
          </p>
          <p>
            {tr('{value}, on {of}', { value: shown.matchType === 'official' ? tr('Official') : tr('Practice'), of: shown.of })}
          </p>
        </div>
      )}
      <details className="text-xs text-body">
        <summary className="cursor-pointer text-muted">{tr('Matches')}</summary>
        <table className="mt-1 w-full tabular-nums">
          <tbody>
            {[...points].reverse().map((point) => (
              <tr key={point.demoId}>
                <td>{new Date(point.playedAt).toLocaleDateString(getLocale())}</td>
                <td>
                  <Link to={replayPath(point.demoId, 1)} className="underline">
                    {formatMapName(point.mapName)}
                  </Link>
                </td>
                <td>{point.matchType === 'official' ? tr('Official') : tr('Practice')}</td>
                <td className="text-right text-ink">{formatStatistic(point.value, unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
