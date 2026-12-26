import { projectToCanvas } from './projection'
import type { CanvasSize, Point2D, WorldBounds } from '../types'

export const DEFAULT_HEATMAP_CELL_SIZE = 24

export interface HeatmapCell {
  x: number
  y: number
  /** Density relative to the cell with the most points, in [0, 1]. */
  weight: number
}

/**
 * Bins projected points into a pixel grid and returns one cell per
 * non-empty bucket, weight normalized to the densest cell. Pure and
 * independent of any particular map image, so it can be unit tested without
 * a canvas.
 */
export function computeHeatmapCells(
  points: Point2D[],
  bounds: WorldBounds,
  size: CanvasSize,
  cellSize: number = DEFAULT_HEATMAP_CELL_SIZE,
): HeatmapCell[] {
  if (points.length === 0) {
    return []
  }

  const cols = Math.max(1, Math.ceil(size.width / cellSize))
  const rows = Math.max(1, Math.ceil(size.height / cellSize))
  const counts = new Array<number>(cols * rows).fill(0)

  for (const point of points) {
    const projected = projectToCanvas(point, bounds, size)
    const col = clampIndex(Math.floor(projected.x / cellSize), cols)
    const row = clampIndex(Math.floor(projected.y / cellSize), rows)
    counts[row * cols + col] += 1
  }

  const maxCount = Math.max(...counts)
  if (maxCount === 0) {
    return []
  }

  const cells: HeatmapCell[] = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const count = counts[row * cols + col]
      if (count > 0) {
        cells.push({
          x: col * cellSize + cellSize / 2,
          y: row * cellSize + cellSize / 2,
          weight: count / maxCount,
        })
      }
    }
  }
  return cells
}

function clampIndex(value: number, length: number): number {
  if (value < 0) {
    return 0
  }
  if (value >= length) {
    return length - 1
  }
  return value
}

/**
 * The sequential "blue" ramp (steps 100->700) from the design system's
 * reference palette, lightest to darkest - used as-is for continuous
 * density encoding so the heatmap never invents an unvalidated color.
 */
export const HEATMAP_COLOR_STEPS = [
  '#cce3fd',
  '#b6d5f8',
  '#9dc8f7',
  '#84b9f3',
  '#6aabf1',
  '#519ced',
  '#338ced',
  '#257de0',
  '#2370cd',
  '#1b64be',
  '#1757ac',
  '#0f4a96',
  '#0e3d7e',
]

export function heatmapColorForWeight(weight: number): string {
  const clamped = Math.min(1, Math.max(0, weight))
  const index = Math.round(clamped * (HEATMAP_COLOR_STEPS.length - 1))
  return HEATMAP_COLOR_STEPS[index]
}

/** Converts a "#rrggbb" hex color to an "rgba(r, g, b, alpha)" string. */
export function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
