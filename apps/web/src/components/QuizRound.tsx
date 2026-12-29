import { useEffect, useMemo, useState } from 'react'
import { fetchReplay, fetchRoundReplay } from '../api/replays'
import { ANSWERS, ANSWER_LABELS, ASK_SPEED, describeOutcome, revealSpeed, SAID } from '../lib/quiz'
import { useMapView } from '../lib/radarCanvas'
import { roundStateAt } from '../lib/replay'
import type { RoundReplay } from '../lib/replay'
import { BUY_LABELS, formatClock } from '../lib/rounds'
import { usePlayback } from '../lib/usePlayback'
import type { DemoReplay, QuizAnswer, QuizQuestion } from '../types'
import { ReplayRadar } from './ReplayRadar'
import { tr } from '../lib/i18n'

interface QuizRoundProps {
  question: QuizQuestion
  stopSeconds: number
  /** Empty until the player answers. */
  answer: QuizAnswer | ''
  onAnswer: (answer: QuizAnswer) => void
  onNext: () => void
  nextLabel: string
}

/** The first seconds of a round, a question, then what happened. */
export function QuizRound({ question, stopSeconds, answer, onAnswer, onNext, nextLabel }: QuizRoundProps) {
  const [replay, setReplay] = useState<DemoReplay | null>(null)
  const [round, setRound] = useState<RoundReplay | null>(null)
  const [error, setError] = useState<string | null>(null)
  const end = !round ? 0 : Math.min(answer ? question.until : stopSeconds, round.endSeconds)
  const { seconds, playing, setPlaying, setSpeed, setSeconds } = usePlayback(end)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchReplay(question.demoId), fetchRoundReplay(question.demoId, question.round)]).then(
      ([demo, file]) => {
        if (!cancelled) {
          setReplay(demo)
          setRound(file)
          setSpeed(ASK_SPEED)
          setPlaying(true)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the round')),
    )
    return () => {
      cancelled = true
    }
  }, [question, setPlaying, setSpeed])

  const view = useMapView(replay)
  const state = useMemo(() => (round ? roundStateAt(round, seconds) : null), [round, seconds])
  const names = useMemo(() => Object.fromEntries(replay?.players.map((player) => [player.steamid, player.name]) ?? []), [replay])

  function choose(chosen: QuizAnswer) {
    setSeconds(stopSeconds)
    setSpeed(revealSpeed(stopSeconds, question.until))
    onAnswer(chosen)
    setPlaying(true)
  }

  function watchAgain() {
    setSpeed(ASK_SPEED)
    setSeconds(0)
    setPlaying(true)
  }

  const right = answer === question.answer
  return (
    <div className="space-y-3">
      {error && (
        <p className="text-sm text-bad">
          {error}{' '}
          <button type="button" onClick={onNext} className="btn btn-sm">
            {tr('Skip this round')}
          </button>
        </p>
      )}
      <p className="flex flex-wrap items-center justify-between gap-x-4 text-sm text-body">
        <span>
          {tr('Attack: {buy}. Defence: {enemyBuy}.', { buy: BUY_LABELS[question.side === 't' ? question.buy : question.enemyBuy], enemyBuy: BUY_LABELS[question.side === 't' ? question.enemyBuy : question.buy] })}
        </span>
        <span className="tabular-nums text-muted">{formatClock(seconds)}</span>
      </p>
      <div className={`mx-auto w-full ${view && view.levels.length > 1 ? 'grid grid-cols-2 gap-2' : 'max-w-[min(100%,58vh)]'}`}>
        {view && state ? (
          view.levels.map((level) => (
            <figure key={level.name}>
              <ReplayRadar state={state} view={view} level={level} names={names} />
              {level.name && <figcaption className="text-center text-xs text-muted">{level.name}</figcaption>}
            </figure>
          ))
        ) : (
          <p className="grid aspect-square place-items-center rounded-lg bg-sunken text-sm text-muted">{tr('Loading the round')}</p>
        )}
      </div>

      {!answer ? (
        <div className="space-y-2">
          <p className="text-center text-sm font-medium text-ink">{tr('Where does this attack end?')}</p>
          <div className="grid grid-cols-3 gap-2">
            {ANSWERS.map((option) => (
              <button key={option} type="button" disabled={!round} onClick={() => choose(option)} className="btn btn-primary min-h-12 justify-center">
                {ANSWER_LABELS[option]}
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-muted">{tr('Turns back: they show up on one side, then end on the other site.')}</p>
          {!playing && round && (
            <p className="text-center">
              <button type="button" onClick={watchAgain} className="btn btn-sm">
                {tr('Watch the start again')}
              </button>
            </p>
          )}
        </div>
      ) : (
        <div className={`space-y-2 rounded-lg border p-3 text-sm ${right ? 'border-good-line bg-good-soft text-good' : 'border-bad-line bg-bad-soft text-bad'}`}>
          <p role="status" className="font-medium">
            {right ? tr('Right.') : tr('Not this time: you said {answer}.', { answer: SAID[answer] })} {describeOutcome(question)}
          </p>
          {question.guess && (
            <p className="text-body">
              {tr('The application said {answer}, the site they were closest to.', { answer: SAID[question.guess] })}
            </p>
          )}
          <button type="button" onClick={onNext} className="btn btn-primary min-h-12 w-full justify-center">
            {nextLabel}
          </button>
        </div>
      )}
    </div>
  )
}
