import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearToken,
  getSessionToken,
  getSteamId,
  getToken,
  getVetoTeam,
  isTokenValid,
  setToken,
  STEAM_TOKEN_STORAGE_KEY,
  TOKEN_STORAGE_KEY,
  setSteamToken,
} from './auth'

class MemoryStorage implements Storage {
  private store = new Map<string, string>()
  get length() {
    return this.store.size
  }
  clear(): void {
    this.store.clear()
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null
  }
  removeItem(key: string): void {
    this.store.delete(key)
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
}

globalThis.localStorage = new MemoryStorage()

function base64url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fakeJwt(payload: Record<string, unknown>): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = base64url(JSON.stringify(payload))
  return `${header}.${body}.signature`
}

beforeEach(() => {
  localStorage.clear()
})

describe('token storage', () => {
  it('returns null when no token is stored', () => {
    expect(getToken()).toBeNull()
  })

  it('round-trips a token through set/get/clear', () => {
    setToken('abc.def.ghi')
    expect(getToken()).toBe('abc.def.ghi')
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe('abc.def.ghi')

    clearToken()
    expect(getToken()).toBeNull()
  })
})

describe('isTokenValid', () => {
  it('rejects a null token', () => {
    expect(isTokenValid(null)).toBe(false)
  })

  it('rejects a malformed token', () => {
    expect(isTokenValid('not-a-jwt')).toBe(false)
  })

  it('accepts a token with no exp claim', () => {
    expect(isTokenValid(fakeJwt({ steamId: '123' }))).toBe(true)
  })

  it('accepts a token whose exp is in the future', () => {
    const exp = Math.floor(Date.now() / 1000) + 3600
    expect(isTokenValid(fakeJwt({ exp }))).toBe(true)
  })

  it('rejects a token whose exp is in the past', () => {
    const exp = Math.floor(Date.now() / 1000) - 3600
    expect(isTokenValid(fakeJwt({ exp }))).toBe(false)
  })
})

describe('getSteamId', () => {
  it('returns null when no steam token is stored', () => {
    expect(getSteamId()).toBeNull()
  })

  it('returns null when the stored steam token is expired', () => {
    const exp = Math.floor(Date.now() / 1000) - 3600
    setSteamToken(fakeJwt({ steamId: '76561198000000000', exp }))
    expect(getSteamId()).toBeNull()
  })

  it('returns the steamId claim from a valid steam token', () => {
    setSteamToken(fakeJwt({ steamId: '76561198000000000' }))
    expect(getSteamId()).toBe('76561198000000000')
    expect(localStorage.getItem(STEAM_TOKEN_STORAGE_KEY)).not.toBeNull()
  })

  it('returns null when the steamId claim is not a string', () => {
    setSteamToken(fakeJwt({ steamId: 123 }))
    expect(getSteamId()).toBeNull()
  })
})

describe('getVetoTeam', () => {
  it('decodes team names as UTF-8', () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ team: 'Équipe 東' }))
    expect(getVetoTeam(`header.${base64url(String.fromCharCode(...bytes))}.signature`)).toBe('Équipe 東')
  })

  it('returns null for a missing or malformed token', () => {
    expect(getVetoTeam('')).toBeNull()
    expect(getVetoTeam(fakeJwt({}))).toBeNull()
  })
})

describe('getSessionToken', () => {
  const past = Math.floor(Date.now() / 1000) - 3600

  it('prefers the administrator over Steam', () => {
    setSteamToken(fakeJwt({ steamId: '1' }))
    expect(getSessionToken()).toBe(fakeJwt({ steamId: '1' }))
    setToken(fakeJwt({ sub: 'admin' }))
    expect(getSessionToken()).toBe(fakeJwt({ sub: 'admin' }))
  })

  it('falls back to Steam once the administrator session has expired', () => {
    setSteamToken(fakeJwt({ steamId: '1' }))
    setToken(fakeJwt({ sub: 'admin', exp: past }))
    expect(getSessionToken()).toBe(fakeJwt({ steamId: '1' }))
  })

  it('is null when both have expired', () => {
    setSteamToken(fakeJwt({ steamId: '1', exp: past }))
    expect(getSessionToken()).toBeNull()
  })
})
