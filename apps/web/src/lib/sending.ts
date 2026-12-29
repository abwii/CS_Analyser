import { tr } from './i18n'

/** Parts sent at the same time: the next one leaves while the server stores the last. */
export const PARALLEL_PARTS = 2
/** Speed is the one of the last seconds, so that it follows the connection. */
const SPEED_WINDOW_MS = 15_000
const MIN_WINDOW_MS = 2_000

export interface SendProgress {
  /** Bytes of the file that arrived. */
  done: number
  /** Bytes of the file per second, 0 until it can be told. */
  speed: number
  /** The connection is cut, or the server does not answer. */
  waiting: boolean
}

/** Follows how fast a file leaves. Compression counts: only the bytes of the file matter to whoever waits. */
export class SpeedMeter {
  private samples: { at: number; done: number }[] = []

  add(at: number, done: number): number {
    this.samples.push({ at, done })
    while (this.samples.length > 2 && at - this.samples[1].at > SPEED_WINDOW_MS) {
      this.samples.shift()
    }
    const first = this.samples[0]
    return at - first.at < MIN_WINDOW_MS ? 0 : Math.max(0, ((done - first.done) * 1000) / (at - first.at))
  }

  reset(): void {
    this.samples = []
  }
}

export function formatRemaining(seconds: number): string {
  if (seconds < 60) {
    return tr('less than a minute left')
  }
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? tr('about {minutes} min left', { minutes }) : tr('about {hours} h {minutes} min left', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}

export function describeProgress({ done, speed, waiting }: SendProgress, size: number): string {
  const percent = tr('{percent}% of {size} MB', { percent: Math.floor((100 * done) / size), size: Math.max(1, Math.round(size / 1e6)) })
  if (waiting) {
    return tr('{percent}. The connection is cut, it goes on as soon as it is back.', { percent })
  }
  if (done >= size) {
    return tr('{percent}, finishing', { percent })
  }
  return speed > 0 ? tr('{percent}, {speed} MB/s, {remaining}', { percent, speed: (speed / 1e6).toFixed(1), remaining: formatRemaining((size - done) / speed) }) : percent
}

/** How long to wait before trying again, a little longer each time. */
export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 15_000)
}
