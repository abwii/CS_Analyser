import { formatClock, formatRounds } from '../lib/rounds'
import type { RoundShare, RoundTiming } from '../types'
import { approximately, percent, tr } from '../lib/i18n'

/** Opens the rounds behind a figure, given by their position in the list, and the moment to watch in them. */
export type ShowRounds = (title: string, rounds: number[], seconds?: number) => void

const BUTTON = 'whitespace-nowrap text-left underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900 print:no-underline'

interface ShareFigureProps {
  share: RoundShare
  title: string
  /** When it happens in the round, if known. */
  seconds?: number
  onShow: ShowRounds
}

/** A percentage with its sample, marked as approximate under the minimum sample. A single case is only counted. */
export function ShareFigure({ share, title, seconds, onShow }: ShareFigureProps) {
  const count = tr('{count} of {of}', { count: share.rounds.length, of: share.of })
  const approximate = share.percent === null && share.of > 1 ? approximately((100 * share.rounds.length) / share.of) : null
  if (share.rounds.length === 0) {
    return <span className="whitespace-nowrap text-muted">{share.percent !== null || approximate ? `${approximate ?? percent(0)} (${count})` : count}</span>
  }
  return (
    <button type="button" onClick={() => onShow(title, share.rounds, seconds)} className={BUTTON}>
      {share.percent === null ? (
        <span className="text-muted" title={tr('Too few rounds to conclude')}>
          {approximate ? <span className="text-warn">{approximate}</span> : count}
          {approximate && ` (${count})`}
        </span>
      ) : (
        <>
          <span className="font-medium text-ink">{percent(share.percent)}</span> <span className="text-muted">({count})</span>
        </>
      )}
    </button>
  )
}

interface TimingFigureProps {
  timing: RoundTiming
  title: string
  onShow: ShowRounds
  /** Defaults to the clock of the round. */
  format?: (seconds: number) => string
}

/** The usual moment, with the range half of the rounds fall in. Without that range, there are too few of them to be sure. */
export function TimingFigure({ timing, title, onShow, format = formatClock }: TimingFigureProps) {
  if (timing.rounds.length === 0) {
    return <span className="text-muted">{tr('Never')}</span>
  }
  const { earlySeconds: early, medianSeconds: median, lateSeconds: late } = timing
  return (
    <button type="button" onClick={() => onShow(title, timing.rounds)} className={BUTTON}>
      {median === null ? (
        <span className="text-muted">{formatRounds(timing.rounds.length)}</span>
      ) : early === null || late === null ? (
        <span className="text-muted" title={tr('Too few rounds to conclude')}>
          <span className="text-warn">≈ {format(median)}</span> ({formatRounds(timing.rounds.length)})
        </span>
      ) : (
        <>
          <span className="font-medium text-ink">{format(median)}</span>{' '}
          <span className="text-muted">
            {tr('({early} to {late}, {rounds})', { early: format(early), late: format(late), rounds: formatRounds(timing.rounds.length) })}
          </span>
        </>
      )}
    </button>
  )
}
