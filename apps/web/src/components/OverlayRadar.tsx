import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { OverlayPoint } from '../lib/overlay'
import { projectToCanvas } from '../lib/projection'
import { GRENADE_COLORS, GRENADE_RADIUS, RADAR_SIZE, drawMap, useImage } from '../lib/radarCanvas'
import type { MapLevel, MapView } from '../lib/radarCanvas'
import type { GrenadeState } from '../lib/replay'
import { formatClock } from '../lib/rounds'
import { getLocale, tr } from '../lib/i18n'

const SIZE = { width: RADAR_SIZE, height: RADAR_SIZE }
/** How far from a dot, in screen pixels, it still answers to the pointer. */
const REACH = 16
/** Size of a spot in the density view, in game units. */
const SPOT_RADIUS = 220

export interface PlayerMark {
  color: string
  /** Written in the dot, so that a player is not known by the colour only. */
  label: string
}

interface OverlayRadarProps {
  points: OverlayPoint[]
  grenades: GrenadeState[]
  view: MapView
  level: MapLevel
  marks: Record<string, PlayerMark>
  names: Record<string, string>
  density: boolean
  seconds: number
  /** Key of the round to make stand out. */
  highlighted: string | null
  onHover: (point: OverlayPoint | null) => void
  onOpen: (point: OverlayPoint) => void
}

/** One level of the map with the players of many rounds at the same instant. */
export function OverlayRadar({ points, grenades, view, level, marks, names, density, seconds, highlighted, onHover, onOpen }: OverlayRadarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const image = useImage(level.imageUrl)
  const [near, setNear] = useState<{ point: OverlayPoint; x: number; y: number } | null>(null)
  const visible = points.filter((point) => level.isOnLevel(point.z))

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      return
    }
    const px = RADAR_SIZE / Math.max(canvas.clientWidth, 1)
    const scale = RADAR_SIZE / (view.bounds.maxX - view.bounds.minX)
    drawMap(context, image, view, level.isOnLevel)
    const shown = points.filter((point) => level.isOnLevel(point.z))

    for (const grenade of grenades.filter((item) => level.isOnLevel(item.z))) {
      const color = GRENADE_COLORS[grenade.kind]
      const { x, y } = projectToCanvas(grenade, view.bounds, SIZE)
      if (grenade.state === 'flying') {
        context.globalAlpha = 0.7
        context.strokeStyle = color
        context.lineWidth = px
        context.beginPath()
        for (const point of grenade.trail) {
          const at = projectToCanvas(point, view.bounds, SIZE)
          context.lineTo(at.x, at.y)
        }
        context.stroke()
      } else {
        // Light enough for several smokes at the same place to add up.
        context.globalAlpha = 0.22
        context.fillStyle = color
        context.beginPath()
        context.arc(x, y, GRENADE_RADIUS[grenade.kind] * scale, 0, Math.PI * 2)
        context.fill()
      }
    }
    context.globalAlpha = 1

    if (density) {
      const radius = SPOT_RADIUS * scale
      // Spots add up: the more often someone stands there, the brighter.
      const strength = Math.min(0.5, 3 / Math.sqrt(Math.max(shown.length, 1)))
      context.globalCompositeOperation = 'lighter'
      for (const point of shown) {
        const { x, y } = projectToCanvas(point, view.bounds, SIZE)
        const spot = context.createRadialGradient(x, y, 0, x, y, radius)
        spot.addColorStop(0, `rgba(51, 140, 237, ${strength})`)
        spot.addColorStop(1, 'rgba(51, 140, 237, 0)')
        context.fillStyle = spot
        context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
      }
      context.globalCompositeOperation = 'source-over'
      return
    }

    const radius = 7 * px
    context.font = `700 ${9 * px}px system-ui, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    // The round under the pointer goes on top.
    for (const point of [...shown].sort((a, b) => Number(a.round.key === highlighted) - Number(b.round.key === highlighted))) {
      const { x, y } = projectToCanvas(point, view.bounds, SIZE)
      const mark = marks[point.steamid]
      const angle = (-point.yaw * Math.PI) / 180
      context.globalAlpha = highlighted && point.round.key !== highlighted ? 0.35 : 1
      context.fillStyle = mark.color
      context.beginPath()
      context.moveTo(x + Math.cos(angle) * 1.8 * radius, y + Math.sin(angle) * 1.8 * radius)
      context.arc(x, y, radius, angle + 0.6, angle - 0.6 + Math.PI * 2)
      context.closePath()
      context.fill()
      context.strokeStyle = point.round.key === highlighted ? '#ffffff' : '#0f1726'
      context.lineWidth = 1.5 * px
      context.stroke()
      context.fillStyle = '#0b1220'
      context.fillText(mark.label, x, y + 0.5 * px)
    }
    context.globalAlpha = 1
  }, [points, grenades, view, level, image, marks, density, highlighted])

  function pointNear(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const [x, y] = [event.clientX - box.left, event.clientY - box.top]
    let best: { point: OverlayPoint; x: number; y: number } | null = null
    let distance = REACH
    for (const point of visible) {
      const at = projectToCanvas(point, view.bounds, box)
      const away = Math.hypot(at.x - x, at.y - y)
      if (away < distance) {
        distance = away
        best = { point, x: at.x / box.width, y: at.y / box.height }
      }
    }
    return best
  }

  function hover(found: typeof near) {
    setNear(found)
    onHover(found?.point ?? null)
  }

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        width={RADAR_SIZE}
        height={RADAR_SIZE}
        role="img"
        aria-label={tr('{count} positions. The list of rounds opens each of them.', { count: visible.length }) + (level.name && ` (${level.name})`)}
        onPointerMove={(event) => hover(pointNear(event))}
        onPointerLeave={() => hover(null)}
        onClick={(event) => {
          const found = pointNear(event as unknown as PointerEvent<HTMLCanvasElement>)
          if (found) {
            onOpen(found.point)
          }
        }}
        className={`block aspect-square w-full rounded-lg bg-radar ${near ? 'cursor-pointer' : ''}`}
      />
      {near && (
        <p
          className="pointer-events-none absolute z-10 rounded border border-line bg-surface px-2 py-1 text-xs whitespace-nowrap text-body shadow"
          style={{
            left: `${near.x * 100}%`,
            top: `${near.y * 100}%`,
            transform: `translate(${near.x > 0.6 ? 'calc(-100% - 12px)' : '12px'}, -50%)`,
          }}
        >
          <strong className="font-medium text-ink">{names[near.point.steamid]}</strong>{tr(', round {round} of {date}', { round: near.point.round.round, date: new Date(near.point.round.demo.playedAt).toLocaleDateString(getLocale()) })}
          <span className="block text-muted">{tr('Click to watch from {time}', { time: formatClock(seconds) })}</span>
        </p>
      )}
    </div>
  )
}
