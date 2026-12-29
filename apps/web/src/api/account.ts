import { apiGet, apiGetFile, apiSend } from './client'
import { getSteamToken } from '../lib/auth'
import type { Account } from '../types'

export function fetchAccount(): Promise<Account> {
  return apiGet<Account>('/account')
}

// Both are about the Steam account, even for an administrator signed in with
// both: they use its token on purpose.

export function fetchPlayerAccount(): Promise<Account> {
  return apiGet<Account>('/account', getSteamToken())
}

export function setProfilePublic(profilePublic: boolean): Promise<void> {
  return apiSend<void>('/account', 'PUT', { profilePublic }, getSteamToken())
}

/** Everything stored about the signed-in player, as a file. */
export function fetchMyData(): Promise<Blob> {
  return apiGetFile('/account/export', getSteamToken())
}

export function eraseMyData(): Promise<void> {
  return apiSend<void>('/account', 'DELETE', undefined, getSteamToken())
}

/** Stops hiding the player in the demos sent from now on. */
export function showMeAgain(): Promise<void> {
  return apiSend<void>('/account/erasure', 'DELETE', undefined, getSteamToken())
}
