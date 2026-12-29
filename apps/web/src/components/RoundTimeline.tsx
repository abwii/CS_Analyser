import { useState } from 'react'
import { Link } from 'react-router-dom'
import { describeRound, economyOf, formatDollars, halves, roundEnd, sideOfTeam, teamName, winnerOf } from '../lib/matchReport'
import type { RoundEnd } from '../lib/matchReport'
import { overlayPath } from '../lib/overlay'
import { replayPath } from '../lib/replay'
import { BUY_LABELS } from '../lib/rounds'
import type { Buy, DemoRound, MatchReport } from '../types'
import { tr } from '../lib/i18n'

const COLUMN = 34
const HALF_GAP = 12
const CHART_HEIGHT = 132
const TOP = 8

const TEAM_COLORS: Record<number, string> = { 2: 'var(--color-team-one)', 3: 'var(--color-team-two)' }

const ENDS: Record<RoundEnd, { label: string; path: string }> = {
  elimination: { label: tr('Everyone killed'), path: 'M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4M8 3.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9' },
  exploded: { label: tr('Bomb exploded'), path: 'M8 1l1.6 4L14 3.6 11.5 7.4 15 9.6l-4.2.4.6 4.4L8 11.6 4.6 14.4l.6-4.4L1 9.6l3.5-2.2L2 3.6 6.4 5z' },
  defused: { label: tr('Bomb defused'), path: 'M2.5 8.5l3.8 4L13.5 4' },
  time: { label: tr('Time ran out'), path: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2M8 4.8V8l2.4 1.6' },
}

const BUY_BARS: Record<Buy, number> = { pistol: 1, eco: 1, force: 2, full: 3 }

function EndIcon({ end }: { end: RoundEnd }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d={ENDS[end].path} />
    </svg>
  )
}

/** One to three bars, a ring for a pistol round. */
function BuyIcon({ buy }: { buy: Buy }) {
  if (buy === 'pistol') {
    return <span aria-hidden className="h-2 w-2 rounded-full border-[1.5px] border-muted" />
  }
  return (
    <span aria-hidden className="flex h-2 items-end gap-px">
      {[1, 2, 3].map((bar) => (
        <span key={bar} className={`w-1 rounded-[1px] ${bar <= BUY_BARS[buy] ? 'bg-muted' : 'bg-line'}`} style={{ height: 2 + bar * 2 }} />
      ))}
    </span>
  )
}

const MEASURES = { equipment: tr('Equipment'), money: tr('Money left') } as const
type MeasureId = keyof typeof MEASURES

/** How each round ended, over what both teams owned in it. */
export function RoundTimeline({ demoId, report }: { demoId: string; report: MatchReport }) {
  const [active, setActive] = useState<number | null>(null)
  const [measure, setMeasure] = useState<MeasureId>('equipment')
  const { rounds, sides } = report
  const names = Object.fromEntries(sides.map((side) => [side.number, teamName(side)]))

  const parts = halves(rounds)
  const left = new Map<number, number>()
  let x = 0
  parts.forEach((half, index) => {
    x += index > 0 ? HALF_GAP : 0
    for (const round of half) {
      left.set(round.round, x)
      x += COLUMN
    }
  })
  const width = x
  const at = (round: DemoRound) => left.get(round.round) ?? 0

  const highest = Math.max(1, ...rounds.flatMap((round) => [round.t[measure], round.ct[measure]]))
  const step = [2000, 5000, 10000, 20000, 50000].find((size) => highest / size <= 4) ?? 100000
  const max = Math.ceil(highest / step) * step
  const y = (value: number) => TOP + (1 - value / max) * (CHART_HEIGHT - TOP * 2)
  const ticks = Array.from({ length: max / step + 1 }, (_, index) => index * step)

  const shown = rounds.find((round) => round.round === active)
  const describeBuys = (round: DemoRound) =>
    sides
      .map((side) => {
        const economy = economyOf(round, side.number)
        return economy && tr('{team} {buy} ({equipment}, {money} left)', { team: names[side.number], buy: BUY_LABELS[economy.buy].toLowerCase(), equipment: formatDollars(economy.equipment), money: formatDollars(economy.money) })
      })
      .filter(Boolean)
      .join('. ')

  return (
    <section className="card">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <h2 className="block-title mr-auto">{tr('Round by round')}</h2>
        {report.replay && (
          <p className="flex flex-wrap gap-x-3 text-xs text-muted">
            {tr('All rounds together:')}
            {sides.map((side) => (
              <Link
                key={side.number}
                to={overlayPath(
                  rounds.flatMap((round) => {
                    const playedOn = sideOfTeam(round, side.number)
                    return playedOn ? [{ demoId, round: round.round, side: playedOn, playedAt: report.playedAt }] : []
                  }),
                  `${names[side.number]}, whole match`,
                )}
                className="text-body underline"
              >
                {names[side.number]}
              </Link>
            ))}
          </p>
        )}
        <label className="text-xs text-body">
          {tr('Curve')}{' '}
          <select value={measure} onChange={(event) => setMeasure(event.target.value as MeasureId)} className="ml-1 field field-sm">
            {Object.entries(MEASURES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <p aria-live="polite" className="min-h-14 px-4 pt-3 text-sm text-body sm:min-h-8">
        {shown ? (
          <>
            <span className="font-medium text-ink">{describeRound(shown, names)}.</span> {describeBuys(shown)}.
          </>
        ) : (
          <span className="text-muted">{report.replay ? tr('Point at a round to read it, click to watch it.') : tr('Point at a round to read it.')}</span>
        )}
      </p>

      <div className="flex px-4 pb-3 pt-2">
        <div className="w-24 shrink-0 pr-2 text-xs sm:w-32">
          <div className="h-5" />
          {sides.map((side) => (
            <p key={side.number} className="flex h-[52px] items-center gap-2 font-medium text-ink">
              <span aria-hidden className="h-4 w-1 shrink-0 rounded" style={{ backgroundColor: TEAM_COLORS[side.number] }} />
              <span className="line-clamp-2 break-words">{names[side.number]}</span>
            </p>
          ))}
          <div className="relative text-muted" style={{ height: CHART_HEIGHT }}>
            {ticks.map((tick) => (
              <span key={tick} className="absolute right-0 -translate-y-1/2 tabular-nums" style={{ top: y(tick) }}>
                {tick === 0 ? '$0' : `$${tick / 1000}k`}
              </span>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto pb-2">
          <div className="relative" style={{ width }} onPointerLeave={() => setActive(null)}>
            <ol className="relative h-[124px]">
              {rounds.map((round) => {
                const winner = winnerOf(round)
                const end = roundEnd(round)
                const content = (
                  <>
                    <span className="block h-5 text-center text-xs tabular-nums text-muted">{round.round}</span>
                    {sides.map((side) => {
                      const economy = economyOf(round, side.number)
                      const colors = sideOfTeam(round, side.number) === 't' ? 'bg-side-t-soft text-side-t' : 'bg-side-ct-soft text-side-ct'
                      return (
                        <span key={side.number} className="flex h-[52px] flex-col items-center justify-center gap-1">
                          <span className={`flex h-7 w-7 items-center justify-center rounded ${winner === side.number ? colors : ''}`}>
                            {winner === side.number ? end ? <EndIcon end={end} /> : 'W' : <span aria-hidden className="h-1 w-1 rounded-full bg-line-strong" />}
                          </span>
                          <span className="flex h-2 items-end">{economy && <BuyIcon buy={economy.buy} />}</span>
                        </span>
                      )
                    })}
                  </>
                )
                const props = {
                  'aria-label': `${describeRound(round, names)}. ${describeBuys(round)}`,
                  onPointerEnter: () => setActive(round.round),
                  onFocus: () => setActive(round.round),
                  className: `block rounded ${round.round === active ? 'bg-sunken' : ''}`,
                }
                return (
                  <li key={round.round} className="absolute top-0" style={{ left: at(round), width: COLUMN }}>
                    {report.replay ? (
                      <Link to={replayPath(demoId, round.round)} {...props}>
                        {content}
                      </Link>
                    ) : (
                      <span {...props} tabIndex={0} role="img">
                        {content}
                      </span>
                    )}
                  </li>
                )
              })}
            </ol>

            <svg width={width} height={CHART_HEIGHT} role="img" aria-label={tr('{measure} of both teams, round by round. The table below has the figures.', { measure: MEASURES[measure] })} className="block">
              {ticks.map((tick) => (
                <line key={tick} x1={0} x2={width} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" />
              ))}
              {shown && <rect x={at(shown)} y={0} width={COLUMN} height={CHART_HEIGHT} fill="var(--color-line)" opacity={0.6} />}
              {sides.map((side) => (
                <g key={side.number}>
                  {parts.map((half, index) => (
                    <polyline
                      key={index}
                      points={half
                        .flatMap((round) => {
                          const economy = economyOf(round, side.number)
                          return economy ? [`${at(round) + COLUMN / 2},${y(economy[measure])}`] : []
                        })
                        .join(' ')}
                      fill="none"
                      stroke={TEAM_COLORS[side.number]}
                      strokeWidth={2}
                      strokeLinejoin="round"
                    />
                  ))}
                  {rounds.map((round) => {
                    const economy = economyOf(round, side.number)
                    return (
                      economy && (
                        <circle
                          key={round.round}
                          cx={at(round) + COLUMN / 2}
                          cy={y(economy[measure])}
                          r={round.round === active ? 5 : 3.5}
                          fill={TEAM_COLORS[side.number]}
                          stroke="var(--color-surface)"
                          strokeWidth={1.5}
                        />
                      )
                    )
                  })}
                </g>
              ))}
              {rounds.map((round) => (
                <rect key={round.round} x={at(round)} width={COLUMN} height={CHART_HEIGHT} fill="transparent" onPointerEnter={() => setActive(round.round)} />
              ))}
            </svg>
          </div>
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-body">
        {Object.entries(ENDS).map(([end, { label }]) => (
          <li key={end} className="flex items-center gap-1.5">
            <EndIcon end={end as RoundEnd} />
            {label}
          </li>
        ))}
        {(['pistol', 'eco', 'force', 'full'] as Buy[]).map((buy) => (
          <li key={buy} className="flex items-center gap-1.5">
            <BuyIcon buy={buy} />
            {BUY_LABELS[buy]}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-3 rounded bg-side-t-soft ring-1 ring-side-t" />
          {tr('Won on T')}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-3 rounded bg-side-ct-soft ring-1 ring-side-ct" />
          {tr('Won on CT')}
        </li>
      </ul>

      <details className="border-t border-line text-sm">
        <summary className="px-4 py-2 text-xs text-muted">{tr('Figures of each round')}</summary>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <thead className="border-y border-line text-muted">
              <tr>
                <th className="px-4 py-1.5 font-medium">{tr('Round')}</th>
                {sides.map((side) => (
                  <th key={side.number} className="px-4 py-1.5 font-medium">
                    {names[side.number]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rounds.map((round) => (
                <tr key={round.round}>
                  <td className="px-4 py-1.5 text-ink">{describeRound(round, names).replace(/^Round /, '')}</td>
                  {sides.map((side) => {
                    const economy = economyOf(round, side.number)
                    return (
                      <td key={side.number} className="px-4 py-1.5">
                        {economy && tr('{buy}, {equipment}, {money} left', { buy: BUY_LABELS[economy.buy], equipment: formatDollars(economy.equipment), money: formatDollars(economy.money) })}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
