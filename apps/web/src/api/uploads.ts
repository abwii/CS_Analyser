import { getSessionToken } from '../lib/auth'
import { PARALLEL_PARTS, retryDelay, SpeedMeter } from '../lib/sending'
import type { SendProgress } from '../lib/sending'
import type { MatchType } from '../types'
import { API_BASE_URL } from './client'
import { tr } from '../lib/i18n'

/** A request that no longer moves is given up and sent again. */
const STALL_MS = 30_000
/** Without anything getting through for this long, the file is given up. It can be resumed later. */
const GIVE_UP_MS = 10 * 60_000
/** The storage refuses smaller parts, but for the last one. */
const MIN_PART_BYTES = 5 * 1024 * 1024
const RESUME_PREFIX = 'cs_analyser_upload:'

export interface DemoDetails {
  playedAt: string
  matchType: MatchType
  teamId: string
  seasonId: string
}

interface PartUpload {
  id: string
  partSize: number
  parts: number
  received: number[]
}

/** The server refused: sending the same thing again would not help. */
class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** The parts of this file compress too well for the storage. */
class TooSmall extends Error {}

/** Only XMLHttpRequest tells how much of a body has left. */
function send(method: string, path: string, body: Blob | string | null, onSent?: (share: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open(method, `${API_BASE_URL}${path}`)
    const token = getSessionToken()
    if (token) {
      request.setRequestHeader('Authorization', `Bearer ${token}`)
    }
    request.setRequestHeader('Content-Type', typeof body === 'string' ? 'application/json' : 'application/octet-stream')
    let stalled = setTimeout(() => request.abort(), STALL_MS)
    request.upload.onprogress = (event) => {
      clearTimeout(stalled)
      stalled = setTimeout(() => request.abort(), STALL_MS)
      onSent?.(event.loaded / event.total)
    }
    const cut = () => {
      clearTimeout(stalled)
      reject(new Error(tr('the connection was cut')))
    }
    request.onerror = cut
    request.onabort = cut
    request.onload = () => {
      clearTimeout(stalled)
      if (request.status < 300) {
        resolve(request.responseText)
      } else if (request.status >= 500 || request.status === 429 || request.status === 408) {
        reject(new Error(request.responseText.trim() || tr('the server answered {status}', { status: request.status })))
      } else {
        reject(new Refused(request.responseText.trim() || tr('the server answered {status}', { status: request.status }), request.status))
      }
    }
    request.send(body)
  })
}

/** Waits before another attempt, or until the browser is back online. */
function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener('online', done)
      resolve()
    }
    const timer = setTimeout(done, milliseconds)
    window.addEventListener('online', done)
  })
}

async function compress(part: Blob): Promise<Blob> {
  return new Response(part.stream().pipeThrough(new CompressionStream('gzip'))).blob()
}

function remember(key: string, id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(key, id)
    } else {
      localStorage.removeItem(key)
    }
  } catch {
    // Without storage, the file only starts over after a reload.
  }
}

/**
 * Sends a demo in parts. A cut connection only loses the parts on their way,
 * and choosing the same file again goes on from what already arrived.
 */
export async function sendDemo(file: File, details: DemoDetails, onProgress: (progress: SendProgress) => void): Promise<void> {
  // Archives are compressed already.
  const canCompress = /\.dem$/i.test(file.name) && 'CompressionStream' in window
  try {
    await sendParts(file, details, canCompress, onProgress)
  } catch (error) {
    if (!(error instanceof TooSmall)) {
      throw error
    }
    await sendParts(file, details, false, onProgress)
  }
}

async function sendParts(file: File, details: DemoDetails, gzip: boolean, onProgress: (progress: SendProgress) => void): Promise<void> {
  const resumeKey = RESUME_PREFIX + JSON.stringify([file.name, file.size, file.lastModified, gzip, details])
  const meter = new SpeedMeter()
  /** Bytes of the file that left, by part on its way. */
  const leaving = new Map<number, number>()
  let arrived = 0
  let lastSuccess = Date.now()
  let failed = false
  let cuts = 0

  function report() {
    const done = Math.min(file.size, arrived + [...leaving.values()].reduce((sum, bytes) => sum + bytes, 0))
    if (cuts > 0) {
      meter.reset()
    }
    onProgress({ done, speed: meter.add(Date.now(), done), waiting: cuts > 0 })
  }

  async function insist<T>(action: () => Promise<T>): Promise<T> {
    let cut = false
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const result = await action()
          lastSuccess = Date.now()
          return result
        } catch (error) {
          if (failed || error instanceof Refused || error instanceof TooSmall || Date.now() - lastSuccess > GIVE_UP_MS) {
            throw error
          }
          if (!cut) {
            cut = true
            cuts++
          }
          report()
          await pause(retryDelay(attempt))
        }
      }
    } finally {
      if (cut) {
        cuts--
      }
    }
  }

  async function open(): Promise<PartUpload> {
    const known = localStorage.getItem(resumeKey)
    if (known) {
      try {
        return JSON.parse(await insist(() => send('GET', `/uploads/${known}`, null))) as PartUpload
      } catch (error) {
        if (!(error instanceof Refused) || error.status !== 404) {
          throw error
        }
      }
    }
    const input = JSON.stringify({ fileName: file.name, size: file.size, gzip, ...details })
    const created = JSON.parse(await insist(() => send('POST', '/uploads', input))) as PartUpload
    remember(resumeKey, created.id)
    return created
  }

  report()
  const upload = await open()
  const received = new Set(upload.received)
  const sizeOf = (number: number) => Math.min(upload.partSize, file.size - (number - 1) * upload.partSize)
  const missing = Array.from({ length: upload.parts }, (_, index) => index + 1).filter((number) => !received.has(number))
  arrived = [...received].reduce((sum, number) => sum + sizeOf(number), 0)
  report()

  async function worker() {
    for (let number = missing.shift(); number !== undefined && !failed; number = missing.shift()) {
      const current = number
      const start = (current - 1) * upload.partSize
      const raw = file.slice(start, start + sizeOf(current))
      const body = gzip ? await compress(raw) : raw
      if (gzip && current < upload.parts && body.size < MIN_PART_BYTES) {
        throw new TooSmall()
      }
      await insist(() => {
        leaving.set(current, 0)
        return send('PUT', `/uploads/${upload.id}/parts/${current}`, body, (share) => {
          leaving.set(current, share * raw.size)
          report()
        }).catch((error: unknown) => {
          leaving.delete(current)
          throw error
        })
      })
      leaving.delete(current)
      arrived += raw.size
      report()
    }
  }

  try {
    await Promise.all(
      Array.from({ length: PARALLEL_PARTS }, () =>
        worker().catch((error: unknown) => {
          failed = true
          throw error
        }),
      ),
    )
    await insist(() => send('POST', `/uploads/${upload.id}/complete`, null))
  } catch (error) {
    if (error instanceof TooSmall) {
      remember(resumeKey, null)
      await send('DELETE', `/uploads/${upload.id}`, null).catch(() => undefined)
    }
    throw error
  }
  remember(resumeKey, null)
}
