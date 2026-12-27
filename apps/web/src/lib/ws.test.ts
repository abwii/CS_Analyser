import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildWebSocketUrl } from './ws'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('buildWebSocketUrl', () => {
  it('uses an absolute API base url', () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:5173' } })
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8080')
    expect(buildWebSocketUrl('/veto/ws')).toBe('ws://localhost:8080/veto/ws')
  })

  it('resolves a same-origin path against the page, keeping TLS', () => {
    vi.stubGlobal('window', { location: { origin: 'https://example.com' } })
    vi.stubEnv('VITE_API_BASE_URL', '/api')
    expect(buildWebSocketUrl('/veto/ws')).toBe('wss://example.com/api/veto/ws')
  })
})
