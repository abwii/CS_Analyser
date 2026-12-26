export interface SseEvent {
  event?: string
  data: string
}

/**
 * Splits a Server-Sent Events byte stream buffer into complete frames
 * (separated by a blank line) and whatever incomplete frame is left over to
 * be prefixed onto the next chunk. Lines outside "event:"/"data:" (such as
 * ": heartbeat" comment lines) are ignored, and a frame with no "data:"
 * line is dropped rather than emitted empty.
 */
export function parseSseEvents(buffer: string): { events: SseEvent[]; remainder: string } {
  const events: SseEvent[] = []
  let remainder = buffer
  let separatorIndex = remainder.indexOf('\n\n')

  while (separatorIndex !== -1) {
    const rawFrame = remainder.slice(0, separatorIndex)
    remainder = remainder.slice(separatorIndex + 2)

    let eventName: string | undefined
    const dataLines: string[] = []
    for (const line of rawFrame.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trim())
      }
    }
    if (dataLines.length > 0) {
      events.push({ event: eventName, data: dataLines.join('\n') })
    }

    separatorIndex = remainder.indexOf('\n\n')
  }

  return { events, remainder }
}
