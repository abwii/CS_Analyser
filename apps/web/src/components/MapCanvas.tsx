import { useEffect, useRef, useState } from 'react'
import { computeHeatmapCells, heatmapColorForWeight, hexToRgba } from '../lib/heatmap'
import { projectToCanvas } from '../lib/projection'
import type { Point2D, WorldBounds } from '../types'
import { tr } from '../lib/i18n'

const heatmapCellSize = 24
const heatmapRadius = heatmapCellSize * 1.8

interface MapCanvasProps {
  mapImageUrl: string
  bounds: WorldBounds
  points: Point2D[]
  width?: number
  height?: number
  pointColor?: string
  pointRadius?: number
  /** Replaces the discrete point dots with a density heatmap overlay. */
  heatmap?: boolean
}

export function MapCanvas({
  mapImageUrl,
  bounds,
  points,
  width = 800,
  height = 800,
  pointColor = '#ef4444',
  pointRadius = 4,
  heatmap = false,
}: MapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [imageError, setImageError] = useState(false)

  useEffect(() => {
    setImage(null)
    setImageError(false)

    if (!mapImageUrl) {
      return
    }

    const img = new Image()
    img.onload = () => setImage(img)
    img.onerror = () => setImageError(true)
    img.src = mapImageUrl

    return () => {
      img.onload = null
      img.onerror = null
    }
  }, [mapImageUrl])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const context = canvas.getContext('2d')
    if (!context) {
      return
    }

    context.clearRect(0, 0, width, height)
    if (image) {
      context.drawImage(image, 0, 0, width, height)
    }

    if (heatmap) {
      const cells = computeHeatmapCells(points, bounds, { width, height }, heatmapCellSize)
      for (const cell of cells) {
        const color = heatmapColorForWeight(cell.weight)
        const gradient = context.createRadialGradient(cell.x, cell.y, 0, cell.x, cell.y, heatmapRadius)
        gradient.addColorStop(0, hexToRgba(color, 0.15 + 0.55 * cell.weight))
        gradient.addColorStop(1, hexToRgba(color, 0))
        context.fillStyle = gradient
        context.beginPath()
        context.arc(cell.x, cell.y, heatmapRadius, 0, Math.PI * 2)
        context.fill()
      }
      return
    }

    context.fillStyle = pointColor
    for (const point of points) {
      const projected = projectToCanvas(point, bounds, { width, height })
      context.beginPath()
      context.arc(projected.x, projected.y, pointRadius, 0, Math.PI * 2)
      context.fill()
    }
  }, [image, points, bounds, width, height, pointColor, pointRadius, heatmap])

  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-line bg-radar"
      style={{ maxWidth: width, aspectRatio: `${width} / ${height}` }}
    >
      {!image && !imageError && mapImageUrl && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-muted">{tr('Loading map')}</div>
      )}
      {imageError && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-bad">{tr('Failed to load map')}</div>
      )}
      <canvas ref={canvasRef} width={width} height={height} className="h-full w-full" />
    </div>
  )
}
