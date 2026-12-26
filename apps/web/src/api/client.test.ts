import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiDelete, apiGet, apiSend, apiUpload } from './client'

// authHeaders() reads lib/auth's getToken(), which calls localStorage -
// not a default global in vitest's node test environment.
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
  clear: () => {},
  key: () => null,
  length: 0,
} as Storage

function mockFetch(status: number, body: string, json?: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(body),
    json: () => Promise.resolve(json),
  } as Response)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('error surfacing', () => {
  it('apiGet throws the backend plain text error body', async () => {
    vi.stubGlobal('fetch', mockFetch(400, 'minX must be less than maxX'))
    await expect(apiGet('/admin/maps/1/calibration')).rejects.toThrow('minX must be less than maxX')
  })

  it('apiSend throws the backend plain text error body', async () => {
    vi.stubGlobal('fetch', mockFetch(400, 'cannot delete the last admin account'))
    await expect(apiSend('/admin/users/1', 'PUT', {})).rejects.toThrow('cannot delete the last admin account')
  })

  it('apiUpload throws the backend plain text error body', async () => {
    vi.stubGlobal('fetch', mockFetch(400, 'unsupported image type: expected png, jpeg or webp'))
    await expect(apiUpload('/admin/maps/1/image', new File([''], 'x.gif'))).rejects.toThrow(
      'unsupported image type: expected png, jpeg or webp',
    )
  })

  it('apiDelete throws the backend plain text error body', async () => {
    vi.stubGlobal('fetch', mockFetch(404, 'map not found'))
    await expect(apiDelete('/admin/maps/1')).rejects.toThrow('map not found')
  })

  it('falls back to a generic message when the error body is empty', async () => {
    vi.stubGlobal('fetch', mockFetch(500, ''))
    await expect(apiGet('/admin/users')).rejects.toThrow('request to /admin/users failed with status 500')
  })

  it('resolves with the parsed JSON body on success', async () => {
    vi.stubGlobal('fetch', mockFetch(200, '', { id: '1' }))
    await expect(apiGet('/admin/users/1')).resolves.toEqual({ id: '1' })
  })
})
