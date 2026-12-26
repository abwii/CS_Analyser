import { describe, expect, it } from 'vitest'
import { computeHeatmapCells, heatmapColorForWeight, HEATMAP_COLOR_STEPS, hexToRgba } from './heatmap'

const bounds = { minX: 0, maxX: 100, minY: 0, maxY: 100 }
const size = { width: 100, height: 100 }

describe('computeHeatmapCells', () => {
  it('returns no cells for an empty point list', () => {
    expect(computeHeatmapCells([], bounds, size)).toEqual([])
  })

  it('gives a single point full weight', () => {
    const cells = computeHeatmapCells([{ x: 50, y: 50 }], bounds, size, 10)
    expect(cells).toHaveLength(1)
    expect(cells[0].weight).toBe(1)
  })

  it('normalizes weight relative to the densest cell', () => {
    // Two points land in the same cell (dense), one in a different cell (sparse).
    const points = [
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 90, y: 90 },
    ]
    const cells = computeHeatmapCells(points, bounds, size, 10)

    expect(cells).toHaveLength(2)
    const dense = cells.find((c) => c.weight === 1)
    const sparse = cells.find((c) => c.weight !== 1)
    expect(dense).toBeDefined()
    expect(sparse?.weight).toBe(0.5)
  })

  it('clamps points outside the projected canvas into the edge cell', () => {
    const cells = computeHeatmapCells([{ x: -1000, y: 99999 }], bounds, size, 10)
    expect(cells).toHaveLength(1)
  })
})

describe('heatmapColorForWeight', () => {
  it('maps weight 0 to the lightest step', () => {
    expect(heatmapColorForWeight(0)).toBe(HEATMAP_COLOR_STEPS[0])
  })

  it('maps weight 1 to the darkest step', () => {
    expect(heatmapColorForWeight(1)).toBe(HEATMAP_COLOR_STEPS[HEATMAP_COLOR_STEPS.length - 1])
  })

  it('clamps out-of-range weights', () => {
    expect(heatmapColorForWeight(-5)).toBe(HEATMAP_COLOR_STEPS[0])
    expect(heatmapColorForWeight(5)).toBe(HEATMAP_COLOR_STEPS[HEATMAP_COLOR_STEPS.length - 1])
  })
})

describe('hexToRgba', () => {
  it('converts a hex color and alpha to an rgba string', () => {
    expect(hexToRgba('#257de0', 0.5)).toBe('rgba(37, 125, 224, 0.5)')
  })
})
