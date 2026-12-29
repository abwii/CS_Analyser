import { useEffect, useMemo, useState } from 'react'
import type { DemoReplay, GrenadeKind, Side, WorldBounds } from '../types'
import { projectToCanvas } from './projection'
import { tr } from './i18n'

/** Width and height of every radar, in canvas pixels. */
export const RADAR_SIZE = 1024
const GROUND_CELL = 64

export const SIDE_COLORS: Record<Side, string> = { t: '#f59e0b', ct: '#38bdf8' }
export const GRENADE_COLORS: Record<GrenadeKind, string> = { smoke: '#cbd5e1', flash: '#fef08a', he: '#f87171', molotov: '#fb923c' }

/** Reach of each grenade, in game units. */
export const GRENADE_RADIUS: Record<GrenadeKind, number> = { smoke: 144, flash: 120, he: 160, molotov: 130 }

export function useImage(url: string): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  useEffect(() => {
    setImage(null)
    if (!url) {
      return
    }
    const loading = new Image()
    loading.onload = () => setImage(loading)
    loading.src = url
    return () => {
      loading.onload = null
    }
  }, [url])
  return image
}

export interface MapLevel {
  /** Empty for a map with a single level. */
  name: string
  imageUrl: string
  /** Whether something at this altitude belongs to the level. */
  isOnLevel: (z: number) => boolean
  isLower: boolean
}

export interface MapView {
  bounds: WorldBounds
  levels: MapLevel[]
  /** Shape of the map when there is no image. */
  ground: DemoReplay['ground']
}

export function mapViewOf({ map, ground }: Pick<DemoReplay, 'map' | 'ground'>): MapView {
  const { lower } = map
  const levels = lower
    ? [
        { name: tr('Upper level'), imageUrl: map.imageUrl, isOnLevel: (z: number) => z >= lower.belowZ, isLower: false },
        { name: tr('Lower level'), imageUrl: lower.imageUrl, isOnLevel: (z: number) => z < lower.belowZ, isLower: true },
      ]
    : [{ name: '', imageUrl: map.imageUrl, isOnLevel: () => true, isLower: false }]
  if (map.bounds) {
    return { bounds: map.bounds, levels, ground }
  }
  // Unknown map: a square around where players walked.
  const xs = ground.map(([x]) => x)
  const ys = ground.map(([, y]) => y)
  const [minX, minY] = [Math.min(...xs) - 200, Math.min(...ys) - 200]
  const side = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) + 200
  return { bounds: { minX, maxX: minX + side, minY, maxY: minY + side }, levels, ground }
}

export function useMapView(replay: Pick<DemoReplay, 'map' | 'ground'> | null | undefined): MapView | null {
  return useMemo(() => (replay ? mapViewOf(replay) : null), [replay])
}

/** Clears the canvas and draws the map, or its shape without an image. */
export function drawMap(context: CanvasRenderingContext2D, image: HTMLImageElement | null, view: Pick<MapView, 'bounds' | 'ground'>, isOnLevel: (z: number) => boolean) {
  context.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE)
  if (image) {
    context.drawImage(image, 0, 0, RADAR_SIZE, RADAR_SIZE)
    return
  }
  context.fillStyle = '#334155'
  const cell = (GROUND_CELL * RADAR_SIZE) / (view.bounds.maxX - view.bounds.minX) + 1
  for (const [x, y, z] of view.ground) {
    if (isOnLevel(z)) {
      const center = projectToCanvas({ x, y }, view.bounds, { width: RADAR_SIZE, height: RADAR_SIZE })
      context.fillRect(center.x - cell / 2, center.y - cell / 2, cell, cell)
    }
  }
}
