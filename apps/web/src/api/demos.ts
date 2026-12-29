import { API_BASE_URL, apiDelete, apiGet, apiSend, apiUpload } from './client'
import { getSessionToken } from '../lib/auth'
import { parseSseEvents } from '../lib/sse'
import type { DemoDetailsInput, DemoProcessedEvent, DemoTeamsInput, DemoUpload, MatchReport, MatchType, PaginatedDemos, UploadResult } from '../types'

const reconnectDelayMs = 3000

export function fetchDemos(page: number, pageSize: number): Promise<PaginatedDemos> {
  return apiGet<PaginatedDemos>(`/demos?page=${page}&pageSize=${pageSize}`)
}

/** Number of the page a demo is on. */
export async function fetchDemoPage(demoId: string, pageSize: number): Promise<number> {
  return (await apiGet<PaginatedDemos>(`/demos?demo=${demoId}&pageSize=${pageSize}`)).page
}

export function updateDemoTeams(demoId: string, input: DemoTeamsInput): Promise<void> {
  return apiSend<void>(`/demos/${demoId}/teams`, 'PUT', input)
}

export function reprocessDemo(demoId: string): Promise<void> {
  return apiSend<void>(`/demos/${demoId}/reprocess`, 'POST', undefined)
}

export function deleteDemo(demoId: string): Promise<void> {
  return apiDelete(`/demos/${demoId}`)
}

export function updateDemoDetails(demoId: string, input: DemoDetailsInput): Promise<void> {
  return apiSend<void>(`/demos/${demoId}`, 'PUT', input)
}

export function uploadDemo(file: File, playedAt: Date, matchType: MatchType, teamId: string, seasonId: string): Promise<UploadResult> {
  return apiUpload<UploadResult>('/upload', file, { playedAt: playedAt.toISOString(), matchType, teamId, seasonId })
}

export function fetchDemoUploads(): Promise<DemoUpload[]> {
  return apiGet<DemoUpload[]>('/demos/uploads')
}

/**
 * Subscribes to the /demos/events SSE stream so the UI learns the instant
 * the Rust worker is done with a file, whatever the outcome, instead of polling /demos on a timer.
 * Reconnects with a fixed delay if the stream drops. Returns a function
 * that stops the subscription.
 */
export function subscribeToDemoEvents(onEvent: (event: DemoProcessedEvent) => void): () => void {
  const controller = new AbortController()

  async function connect() {
    while (!controller.signal.aborted) {
      try {
        const token = getSessionToken()
        const response = await fetch(`${API_BASE_URL}/demos/events`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        })
        if (!response.ok || !response.body) {
          throw new Error(`demo events stream failed with status ${response.status}`)
        }

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''

        for (;;) {
          const { value, done } = await reader.read()
          if (done) {
            break
          }
          buffer += decoder.decode(value, { stream: true })

          const parsed = parseSseEvents(buffer)
          buffer = parsed.remainder
          for (const frame of parsed.events) {
            if (frame.event === 'demo-processed') {
              onEvent(JSON.parse(frame.data) as DemoProcessedEvent)
            }
          }
        }
      } catch {
        // Stream dropped (network issue, server restart, abort): fall
        // through to the retry delay below, unless we were aborted.
      }

      if (controller.signal.aborted) {
        return
      }
      await new Promise((resolve) => setTimeout(resolve, reconnectDelayMs))
    }
  }

  void connect()

  return () => controller.abort()
}

export function fetchMatchReport(demoId: string): Promise<MatchReport> {
  return apiGet<MatchReport>(`/demos/${demoId}/report`)
}
