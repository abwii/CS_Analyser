import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { lineupKey } from '../lib/lineups'
import { projectToCanvas } from '../lib/projection'
import { GRENADE_COLORS, GRENADE_RADIUS, RADAR_SIZE, drawMap, useImage } from '../lib/radarCanvas'
import type { MapLevel, MapView } from '../lib/radarCanvas'
import { GRENADE_LABELS, formatCallout } from '../lib/rounds'
import type { FoundLineup, GrenadeKind, GrenadeTarget, Point3D } from '../types'
import { tr, trCount } from '../lib/i18n'

const SIZE = { width: RADAR_SIZE, height: RADAR_SIZE }
const DARK = '#0b1220'
/** How far from a point, in screen pixels, it still answers to the pointer. */
const REACH = 16
/** So that a kind is not told by the colour only. */
const LETTERS: Record<GrenadeKind, string> = { smoke: 'S', flash: 'F', he: 'H', molotov: 'M' }

interface GrenadeRadarProps {
  view: MapView
  level: MapLevel
  targets: GrenadeTarget[]
  /** Its lineups are drawn, and the other targets fade. */
  chosen: GrenadeTarget | null
  lineup: FoundLineup | null
  onTarget: (target: GrenadeTarget | null) => void
  onLineup: (lineup: FoundLineup) => void
}

type Near = { target: GrenadeTarget } | { lineup: FoundLineup }

/** One level of the map with where grenades land, and where the chosen one is thrown from. */
export function GrenadeRadar({ view, level, targets, chosen, lineup, onTarget, onLineup }: GrenadeRadarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const image = useImage(level.imageUrl)
  const [near, setNear] = useState<Near | null>(null)
  const { bounds } = view

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) {
      return
    }
    const px = RADAR_SIZE / Math.max(canvas.clientWidth, 1)
    const scale = RADAR_SIZE / (bounds.maxX - bounds.minX)
    const place = (point: Point3D) => projectToCanvas(point, bounds, SIZE)
    drawMap(context, image, view, level.isOnLevel)

    const drawTarget = (target: GrenadeTarget, alpha: number) => {
      const { x, y } = place(target.at)
      const color = GRENADE_COLORS[target.kind]
      if (target === chosen) {
        context.beginPath()
        context.arc(x, y, GRENADE_RADIUS[target.kind] * scale, 0, Math.PI * 2)
        context.globalAlpha = 0.35
        context.fillStyle = color
        context.fill()
      }
      context.globalAlpha = alpha
      context.beginPath()
      context.arc(x, y, 9 * px, 0, Math.PI * 2)
      context.fillStyle = color
      context.fill()
      context.strokeStyle = target === chosen ? '#ffffff' : DARK
      context.lineWidth = (target === chosen ? 2.5 : 1.5) * px
      context.stroke()
      context.fillStyle = DARK
      context.font = `700 ${11 * px}px system-ui, sans-serif`
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(LETTERS[target.kind], x, y + 0.5 * px)
      context.globalAlpha = 1
    }

    // The most thrown go on top.
    for (const target of [...targets].reverse()) {
      if (target !== chosen && level.isOnLevel(target.at.z)) {
        drawTarget(target, chosen ? 0.25 : 1)
      }
    }
    for (const one of chosen ? [...chosen.lineups].reverse() : []) {
      const [from, to] = [place(one.from), place(one.landed)]
      const strong = lineup === one
      context.globalAlpha = lineup && !strong ? 0.45 : 1
      for (const [color, width] of [[DARK, 4], ['#ffffff', 2]] as const) {
        context.beginPath()
        context.moveTo(from.x, from.y)
        context.lineTo(to.x, to.y)
        context.setLineDash(one.steady ? [] : [6 * px, 5 * px])
        context.strokeStyle = color
        context.lineWidth = (strong ? width + 1 : width) * px
        context.stroke()
      }
      context.setLineDash([])
      if (level.isOnLevel(one.from.z)) {
        const radius = (strong ? 9 : 7) * px
        context.beginPath()
        context.arc(from.x, from.y, radius, 0, Math.PI * 2)
        context.fillStyle = strong ? '#ffffff' : '#e2e8f0'
        context.fill()
        context.strokeStyle = DARK
        context.lineWidth = 1.5 * px
        context.stroke()
        context.fillStyle = DARK
        context.font = `700 ${10 * px}px system-ui, sans-serif`
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText(String(one.count), from.x, from.y + 0.5 * px)
      }
    }
    context.globalAlpha = 1
    if (chosen && level.isOnLevel(chosen.at.z)) {
      drawTarget(chosen, 1)
    }
  }, [view, bounds, level, image, targets, chosen, lineup])

  function nearest(event: MouseEvent<HTMLCanvasElement>): Near | null {
    const box = event.currentTarget.getBoundingClientRect()
    let best: Near | null = null
    let distance = REACH
    const consider = (point: Point3D, item: Near) => {
      const at = projectToCanvas(point, bounds, box)
      const away = level.isOnLevel(point.z) ? Math.hypot(at.x - (event.clientX - box.left), at.y - (event.clientY - box.top)) : Infinity
      if (away < distance) {
        distance = away
        best = item
      }
    }
    chosen?.lineups.forEach((one) => consider(one.from, { lineup: one }))
    targets.forEach((target) => consider(target.at, { target }))
    return best
  }

  const at = near && projectToCanvas('target' in near ? near.target.at : near.lineup.from, bounds, { width: 100, height: 100 })

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        width={RADAR_SIZE}
        height={RADAR_SIZE}
        role="img"
        aria-label={tr('{count} places where grenades land. The list has them all.', { count: targets.length }) + (level.name && ` (${level.name})`)}
        onPointerMove={(event) => setNear(nearest(event))}
        onPointerLeave={() => setNear(null)}
        onClick={(event) => {
          const item = nearest(event)
          setNear(null)
          if (item && 'lineup' in item) {
            onLineup(item.lineup)
          } else {
            onTarget(item && item.target !== chosen ? item.target : null)
          }
        }}
        className={`block aspect-square w-full rounded-lg bg-radar ${near ? 'cursor-pointer' : ''}`}
      />
      {near && at && (
        <p
          key={'lineup' in near ? lineupKey(near.lineup) : ''}
          className="pointer-events-none absolute z-10 rounded border border-line bg-surface px-2 py-1 text-xs whitespace-nowrap text-body shadow"
          style={{ left: `${at.x}%`, top: `${at.y}%`, transform: `translate(${at.x > 55 ? 'calc(-100% - 14px)' : '14px'}, -50%)` }}
        >
          {'target' in near ? (
            <>
              <strong className="font-medium text-ink">
                {GRENADE_LABELS[near.target.kind]} {near.target.callout ? formatCallout(near.target.callout) : tr('on an unnamed place')}
              </strong>
              <span className="block">
                {trCount(near.target.lineups.length, '{thrown} thrown, 1 way to do it', '{thrown} thrown, {count} ways to do it', { thrown: near.target.count })}
              </span>
            </>
          ) : (
            <>
              <strong className="font-medium text-ink">{tr('From {place}', { place: near.lineup.fromCallout ? formatCallout(near.lineup.fromCallout) : tr('an unnamed place') })}</strong>
              <span className="block">{trCount(near.lineup.count, 'Thrown once', 'Thrown {count} times')}</span>
            </>
          )}
        </p>
      )}
    </div>
  )
}
