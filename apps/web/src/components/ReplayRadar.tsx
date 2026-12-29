import { useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import { projectToCanvas, projectToWorld } from '../lib/projection'
import { GRENADE_COLORS, GRENADE_RADIUS, RADAR_SIZE, SIDE_COLORS, drawMap, useImage } from '../lib/radarCanvas'
import type { MapLevel, MapView } from '../lib/radarCanvas'
import type { GrenadeState, PlayerState, Position, RoundState } from '../lib/replay'
import type { Point2D, ReviewShape } from '../types'

const SIZE = RADAR_SIZE
const BOMB_COLOR = '#ef4444'
const SHAPE_COLOR = '#f472b6'

interface ReplayRadarProps {
  state: RoundState
  view: MapView
  level: MapLevel
  names: Record<string, string>
  /** Player to make stand out. */
  highlighted?: string
  /** Drawings of a note, on this level. */
  shapes?: ReviewShape[]
  /** Set while a shape is being drawn: called with where it starts and ends. */
  onDraw?: (from: Point2D, to: Point2D, done: boolean) => void
}

/** One level of the map at one instant. */
export function ReplayRadar({ state, view, level, names, highlighted, shapes, onDraw }: ReplayRadarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawingFrom = useRef<Point2D | null>(null)
  const image = useImage(level.imageUrl)
  const { bounds } = view
  const { isOnLevel } = level

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      return
    }
    // Players and names keep the same size on a small screen: one pixel of it, in canvas units.
    const px = SIZE / Math.max(canvas.clientWidth, 1)
    const scale = SIZE / (bounds.maxX - bounds.minX)
    const project = (position: Position) => projectToCanvas(position, bounds, { width: SIZE, height: SIZE })

    function circle({ x, y }: { x: number; y: number }, radius: number) {
      context!.beginPath()
      context!.arc(x, y, radius, 0, Math.PI * 2)
    }

    function drawGrenade(grenade: GrenadeState) {
      const color = GRENADE_COLORS[grenade.kind]
      const center = project(grenade)
      if (grenade.state === 'flying') {
        context!.strokeStyle = color
        context!.lineWidth = px
        context!.beginPath()
        for (const point of grenade.trail.map(project)) {
          context!.lineTo(point.x, point.y)
        }
        context!.stroke()
        context!.fillStyle = color
        circle(center, 3 * px)
        context!.fill()
        return
      }
      const radius = GRENADE_RADIUS[grenade.kind] * scale
      const isBurst = grenade.kind === 'flash' || grenade.kind === 'he'
      context!.globalAlpha = isBurst ? 0.7 * grenade.left : 0.55
      context!.fillStyle = color
      circle(center, radius)
      context!.fill()
      context!.globalAlpha = 1
      if (!isBurst) {
        // The ring closes as the smoke or the fire fades.
        context!.strokeStyle = SIDE_COLORS[grenade.side]
        context!.lineWidth = 2 * px
        context!.beginPath()
        context!.arc(center.x, center.y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * grenade.left)
        context!.stroke()
      }
    }

    function drawDead(player: PlayerState) {
      const { x, y } = project(player)
      context!.globalAlpha = 0.6
      context!.strokeStyle = SIDE_COLORS[player.side]
      context!.lineWidth = 2 * px
      const arm = 4 * px
      context!.beginPath()
      context!.moveTo(x - arm, y - arm)
      context!.lineTo(x + arm, y + arm)
      context!.moveTo(x + arm, y - arm)
      context!.lineTo(x - arm, y + arm)
      context!.stroke()
      context!.globalAlpha = 1
    }

    function drawPlayer(player: PlayerState) {
      const center = project(player)
      const angle = (-player.yaw * Math.PI) / 180
      const radius = 7 * px
      context!.fillStyle = SIDE_COLORS[player.side]
      context!.beginPath()
      context!.moveTo(center.x + Math.cos(angle) * 2 * radius, center.y + Math.sin(angle) * 2 * radius)
      context!.arc(center.x, center.y, radius, angle + 0.6, angle - 0.6 + Math.PI * 2)
      context!.closePath()
      context!.fill()
      if (player.blinded) {
        context!.fillStyle = '#ffffff'
        circle(center, radius - 2 * px)
        context!.fill()
      }
      context!.strokeStyle = player.steamid === highlighted ? '#ffffff' : '#0f172a'
      context!.lineWidth = player.steamid === highlighted ? 2.5 * px : px
      circle(center, radius)
      context!.stroke()

      context!.font = `600 ${10 * px}px system-ui, sans-serif`
      context!.textAlign = 'center'
      context!.lineWidth = 2 * px
      context!.strokeStyle = '#0f172a'
      context!.fillStyle = '#ffffff'
      const name = names[player.steamid] ?? ''
      context!.strokeText(name, center.x, center.y + radius + 11 * px)
      context!.fillText(name, center.x, center.y + radius + 11 * px)
    }

    function drawBomb() {
      const { bomb } = state
      if (!bomb || !isOnLevel(bomb.z)) {
        return
      }
      const { x, y } = project(bomb)
      if (bomb.carrier) {
        context!.fillStyle = BOMB_COLOR
        context!.fillRect(x + 4 * px, y - 10 * px, 6 * px, 5 * px)
        return
      }
      context!.fillStyle = bomb.state === 'defused' ? '#22c55e' : BOMB_COLOR
      context!.strokeStyle = '#0f172a'
      context!.lineWidth = px
      context!.fillRect(x - 6 * px, y - 5 * px, 12 * px, 10 * px)
      context!.strokeRect(x - 6 * px, y - 5 * px, 12 * px, 10 * px)
      if (bomb.state === 'exploded') {
        context!.strokeStyle = BOMB_COLOR
        circle({ x, y }, 26 * px)
        context!.stroke()
      }
    }

    function drawShape(shape: ReviewShape) {
      const from = project({ x: shape.x, y: shape.y, z: 0 })
      const to = project({ x: shape.toX, y: shape.toY, z: 0 })
      context!.strokeStyle = SHAPE_COLOR
      context!.lineWidth = 3 * px
      const [dx, dy] = [to.x - from.x, to.y - from.y]
      if (shape.kind === 'zone') {
        circle(from, Math.hypot(dx, dy))
        context!.globalAlpha = 0.2
        context!.fillStyle = SHAPE_COLOR
        context!.fill()
        context!.globalAlpha = 1
        context!.stroke()
        return
      }
      const angle = Math.atan2(dy, dx)
      const head = 12 * px
      context!.beginPath()
      context!.moveTo(from.x, from.y)
      context!.lineTo(to.x, to.y)
      for (const turn of [-0.5, 0.5]) {
        context!.moveTo(to.x, to.y)
        context!.lineTo(to.x - Math.cos(angle + turn) * head, to.y - Math.sin(angle + turn) * head)
      }
      context!.stroke()
    }

    drawMap(context, image, view, isOnLevel)
    const visible = state.players.filter((player) => isOnLevel(player.z))
    visible.filter((player) => !player.alive).forEach(drawDead)
    state.grenades.filter((grenade) => isOnLevel(grenade.z)).forEach(drawGrenade)
    visible.filter((player) => player.alive).forEach(drawPlayer)
    drawBomb()
    shapes?.forEach(drawShape)
  }, [state, view, bounds, image, isOnLevel, names, highlighted, shapes])

  function pointerPosition(event: PointerEvent<HTMLCanvasElement>): Point2D {
    const box = event.currentTarget.getBoundingClientRect()
    return projectToWorld({ x: event.clientX - box.left, y: event.clientY - box.top }, bounds, box)
  }

  function follow(event: PointerEvent<HTMLCanvasElement>, done: boolean) {
    if (drawingFrom.current && onDraw) {
      onDraw(drawingFrom.current, pointerPosition(event), done)
    }
    if (done) {
      drawingFrom.current = null
    }
  }

  return (
    <canvas
      ref={canvasRef}
      width={SIZE}
      height={SIZE}
      onPointerDown={(event) => {
        if (onDraw) {
          event.currentTarget.setPointerCapture(event.pointerId)
          drawingFrom.current = pointerPosition(event)
        }
      }}
      onPointerMove={(event) => follow(event, false)}
      onPointerUp={(event) => follow(event, true)}
      onPointerCancel={() => {
        drawingFrom.current = null
      }}
      className={`block aspect-square w-full rounded-lg bg-radar ${onDraw ? 'cursor-crosshair touch-none' : ''}`}
    />
  )
}
