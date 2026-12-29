import { API_BASE_URL, apiDelete, apiGet, apiSend, apiUpload } from './client'
import type { CompetitiveMap, WorldBounds } from '../types'

export interface MapInput {
  name: string
  active: boolean
}

export function fetchMaps(): Promise<CompetitiveMap[]> {
  return apiGet<CompetitiveMap[]>('/admin/maps')
}

export function createMap(input: MapInput): Promise<CompetitiveMap> {
  return apiSend<CompetitiveMap>('/admin/maps', 'POST', input)
}

export function updateMap(id: string, input: MapInput): Promise<CompetitiveMap> {
  return apiSend<CompetitiveMap>(`/admin/maps/${id}`, 'PUT', input)
}

export function deleteMap(id: string): Promise<void> {
  return apiDelete(`/admin/maps/${id}`)
}

export type MapLevel = 'upper' | 'lower'

export function uploadMapImage(id: string, level: MapLevel, file: File): Promise<CompetitiveMap> {
  return apiUpload<CompetitiveMap>(`/admin/maps/${id}/image?level=${level}`, file)
}

export function updateMapCalibration(id: string, bounds: WorldBounds): Promise<CompetitiveMap> {
  return apiSend<CompetitiveMap>(`/admin/maps/${id}/calibration`, 'PUT', bounds)
}

/** Photo of a map of the game. The address answers 404 for a map without one. */
export function mapPhotoUrl(mapName: string): string {
  return `${API_BASE_URL}/maps/${encodeURIComponent(mapName)}/images/photo`
}
