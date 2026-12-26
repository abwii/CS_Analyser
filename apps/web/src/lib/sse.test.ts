import { describe, expect, it } from 'vitest'
import { parseSseEvents } from './sse'

describe('parseSseEvents', () => {
  it('parses a single complete frame', () => {
    const { events, remainder } = parseSseEvents('event: demo-processed\ndata: {"demoId":"1"}\n\n')

    expect(events).toEqual([{ event: 'demo-processed', data: '{"demoId":"1"}' }])
    expect(remainder).toBe('')
  })

  it('parses multiple frames in one chunk', () => {
    const chunk = 'event: a\ndata: 1\n\nevent: b\ndata: 2\n\n'
    const { events, remainder } = parseSseEvents(chunk)

    expect(events).toEqual([
      { event: 'a', data: '1' },
      { event: 'b', data: '2' },
    ])
    expect(remainder).toBe('')
  })

  it('keeps an incomplete trailing frame as remainder', () => {
    const { events, remainder } = parseSseEvents('event: a\ndata: 1\n\nevent: b\ndata: incompl')

    expect(events).toEqual([{ event: 'a', data: '1' }])
    expect(remainder).toBe('event: b\ndata: incompl')
  })

  it('ignores heartbeat comment lines with no data', () => {
    const { events, remainder } = parseSseEvents(': heartbeat\n\n')

    expect(events).toEqual([])
    expect(remainder).toBe('')
  })

  it('joins multiple data lines within one frame', () => {
    const { events } = parseSseEvents('data: line1\ndata: line2\n\n')

    expect(events).toEqual([{ event: undefined, data: 'line1\nline2' }])
  })
})
