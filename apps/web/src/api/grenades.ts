import type { GrenadeLibrary, SavedGrenade } from '../types'
import { apiDelete, apiGet, apiSend } from './client'

/** Grenades a team throws on a map, or with "all" those of every demo you can see. */
export function fetchGrenades(teamId: string, mapName: string, by: 'team' | 'all', matches: string): Promise<GrenadeLibrary> {
  return apiGet<GrenadeLibrary>(`/teams/${teamId}/grenades?map=${encodeURIComponent(mapName)}&by=${by}&${matches}`)
}

export function fetchGrenadeBook(teamId: string): Promise<SavedGrenade[]> {
  return apiGet<SavedGrenade[]>(`/teams/${teamId}/grenade-book`)
}

export function saveGrenade(teamId: string, input: { demoId: string; number: number; name: string; note: string }): Promise<{ id: string }> {
  return apiSend<{ id: string }>(`/teams/${teamId}/grenade-book`, 'POST', input)
}

export function deleteGrenade(teamId: string, id: string): Promise<void> {
  return apiDelete(`/teams/${teamId}/grenade-book/${id}`)
}
