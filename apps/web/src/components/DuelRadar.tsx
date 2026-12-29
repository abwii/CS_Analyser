import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { balanceOf } from '../lib/duels'
import type { Balance, DuelZone } from '../lib/duels'
import { projectToCanvas } from '../lib/projection'
import { RADAR_SIZE, drawMap, useImage } from '../lib/radarCanvas'
import type { MapLevel, MapView } from '../lib/radarCanvas'
import { formatCallout, formatClock } from '../lib/rounds'
import { weaponLabel } from '../lib/weapons'
import type { Duel, Point3D } from '../types'
import { percent, tr } from '../lib/i18n'

const SIZE = { width: RADAR_SIZE, height: RADAR_SIZE }
/** How far from a point, in screen pixels, it still answers to the pointer. */
const REACH = 14

export const WON_COLOR = '#4ade80'
export const LOST_COLOR = '#fb7185'
const BALANCE_COLORS: Record<Balance, string> = { good: WON_COLOR, bad: LOST_COLOR, even: '#cbd5e1' }

export interface RadarLabel {
  at: Point3D
  text: string
}

interface DuelRadarProps {
  view: MapView
  level: MapLevel
  duels: Duel[]
  /** Drawn instead of the duels. */
  zones?: DuelZone[]
  /** Places written over the duels. */
  labels?: RadarLabel[]
  names: Record<string, string>
  onOpen: (duel: Duel) => void
  onZone: (callout: string) => void
}

/** One level of the map with each duel, from the player of the team to the enemy. */
export function DuelRadar({ view, level, duels, zones, labels, names, onOpen, onZone }: DuelRadarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const image = useImage(level.imageUrl)
  const [near, setNear] = useState<Duel | null>(null)
  const pointed = near && duels.includes(near) ? near : null
  const { bounds } = view

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      return
    }
    const px = RADAR_SIZE / Math.max(canvas.clientWidth, 1)
    const place = (point: Point3D) => projectToCanvas(point, bounds, SIZE)
    const write = (text: string, x: number, y: number) => {
      context.font = `600 ${11 * px}px system-ui, sans-serif`
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.lineWidth = 3 * px
      context.strokeStyle = '#0b1220'
      context.lineJoin = 'round'
      context.strokeText(text, x, y)
      context.fillStyle = '#ffffff'
      context.fillText(text, x, y)
    }
    drawMap(context, image, view, level.isOnLevel)

    if (zones) {
      const most = Math.max(1, ...zones.map((zone) => zone.duels.length))
      for (const zone of zones.filter((item) => level.isOnLevel(item.z))) {
        const { x, y } = place(zone)
        const radius = (8 + 20 * Math.sqrt(zone.duels.length / most)) * px
        const color = BALANCE_COLORS[balanceOf(zone.percent)]
        context.beginPath()
        context.arc(x, y, radius, 0, Math.PI * 2)
        context.globalAlpha = 0.35
        context.fillStyle = color
        context.fill()
        context.globalAlpha = 1
        context.strokeStyle = color
        context.lineWidth = 2 * px
        context.stroke()
        write(zone.percent === null ? `${zone.won}/${zone.duels.length}` : percent(zone.percent), x, y)
      }
      return
    }

    const shown = duels.filter((duel) => level.isOnLevel(duel.at.z) || level.isOnLevel(duel.enemyAt.z))
    // Fewer duels can be drawn stronger. The one under the pointer goes on top.
    const faint = Math.max(0.18, Math.min(0.7, 14 / Math.max(shown.length, 1)))
    for (const duel of [...shown.filter((item) => item !== pointed), ...(pointed ? [pointed] : [])]) {
      const color = duel.won ? WON_COLOR : LOST_COLOR
      const [own, enemy] = [place(duel.at), place(duel.enemyAt)]
      const strong = duel === pointed
      context.strokeStyle = color
      context.globalAlpha = strong ? 1 : pointed ? faint / 2 : faint
      context.lineWidth = (strong ? 2.5 : 1.25) * px
      context.beginPath()
      context.moveTo(own.x, own.y)
      context.lineTo(enemy.x, enemy.y)
      context.stroke()
      context.fillStyle = color
      context.beginPath()
      context.arc(enemy.x, enemy.y, (strong ? 3 : 1.75) * px, 0, Math.PI * 2)
      context.fill()

      context.globalAlpha = strong || !pointed ? 1 : 0.4
      const radius = (strong ? 6 : 4) * px
      context.beginPath()
      if (duel.won) {
        context.arc(own.x, own.y, radius, 0, Math.PI * 2)
        context.fill()
        context.strokeStyle = '#0b1220'
        context.lineWidth = px
        context.stroke()
      } else {
        // A cross, so that a death is not told by the colour only.
        context.moveTo(own.x - radius, own.y - radius)
        context.lineTo(own.x + radius, own.y + radius)
        context.moveTo(own.x + radius, own.y - radius)
        context.lineTo(own.x - radius, own.y + radius)
        context.strokeStyle = '#0b1220'
        context.lineWidth = 4.5 * px
        context.stroke()
        context.strokeStyle = color
        context.lineWidth = 2.25 * px
        context.stroke()
      }
    }
    context.globalAlpha = 1
    for (const label of (labels ?? []).filter((item) => level.isOnLevel(item.at.z))) {
      const { x, y } = place(label.at)
      context.beginPath()
      context.arc(x, y, 11 * px, 0, Math.PI * 2)
      context.strokeStyle = '#ffffff'
      context.lineWidth = 2 * px
      context.stroke()
      write(label.text, x, y - 20 * px)
    }
  }, [view, bounds, level, image, duels, zones, labels, pointed])

  /** What is closest to the pointer, in screen pixels. */
  function closest<Item>(event: MouseEvent<HTMLCanvasElement>, items: Item[], reach: number, points: (item: Item) => Point3D[]): Item | null {
    const box = event.currentTarget.getBoundingClientRect()
    let best: Item | null = null
    let distance = reach
    for (const item of items) {
      for (const point of points(item)) {
        const at = projectToCanvas(point, bounds, box)
        const away = level.isOnLevel(point.z) ? Math.hypot(at.x - (event.clientX - box.left), at.y - (event.clientY - box.top)) : Infinity
        if (away < distance) {
          distance = away
          best = item
        }
      }
    }
    return best
  }

  const duelAt = (event: MouseEvent<HTMLCanvasElement>) => (zones ? null : closest(event, duels, REACH, (duel) => [duel.at, duel.enemyAt]))
  const tip = pointed && projectToCanvas(level.isOnLevel(pointed.at.z) ? pointed.at : pointed.enemyAt, bounds, { width: 100, height: 100 })

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        width={RADAR_SIZE}
        height={RADAR_SIZE}
        role="img"
        aria-label={tr('{count} duels. The table of zones has the figures.', { count: duels.length }) + (level.name && ` (${level.name})`)}
        onPointerMove={(event) => setNear(duelAt(event))}
        onPointerLeave={() => setNear(null)}
        onClick={(event) => {
          const zone = zones && closest(event, zones, 2 * REACH, (item) => [item])
          const duel = duelAt(event)
          if (zone) {
            onZone(zone.callout)
          } else if (duel) {
            onOpen(duel)
          }
        }}
        className={`block aspect-square w-full rounded-lg bg-radar ${pointed || zones ? 'cursor-pointer' : ''}`}
      />
      {pointed && tip && (
        <p
          className="pointer-events-none absolute z-10 rounded border border-line bg-surface px-2 py-1 text-xs whitespace-nowrap text-body shadow"
          style={{
            left: `${tip.x}%`,
            top: `${tip.y}%`,
            transform: `translate(${tip.x > 55 ? 'calc(-100% - 12px)' : '12px'}, -50%)`,
          }}
        >
          <strong className="font-medium text-ink">
            {names[pointed.player]} {pointed.won ? tr('kills') : tr('dies to')} {names[pointed.enemy]}
          </strong>
          <span className="block">
            {weaponLabel(pointed.weapon)}
            {pointed.headshot && `, ${tr('headshot')}`}, {formatClock(pointed.seconds)}
            {pointed.callout && `, ${formatCallout(pointed.callout)}`}
          </span>
          <span className="block text-muted">{tr('Click to watch from 5 seconds before')}</span>
        </p>
      )}
    </div>
  )
}
