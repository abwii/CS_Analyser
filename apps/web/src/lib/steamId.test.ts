import { describe, expect, it } from 'vitest'
import { parseSteamId, parseSteamIds } from './steamId'

describe('parseSteamId', () => {
  it('reads a SteamID64 and a profile URL', () => {
    expect(parseSteamId(' 76561198000000001 ')).toBe('76561198000000001')
    expect(parseSteamId('https://steamcommunity.com/profiles/76561198000000001/')).toBe('76561198000000001')
  })

  it('refuses anything else', () => {
    expect(parseSteamId('12345')).toBeNull()
    expect(parseSteamId('https://steamcommunity.com/id/someone')).toBeNull()
  })
})

it('parseSteamIds removes duplicates and reports what it cannot read', () => {
  expect(parseSteamIds('76561198000000001, 76561198000000002\n76561198000000001 nickname')).toEqual({
    ids: ['76561198000000001', '76561198000000002'],
    invalid: ['nickname'],
  })
})
