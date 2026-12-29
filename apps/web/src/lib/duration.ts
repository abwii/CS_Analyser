import { tr } from './i18n'

/** A duration in the largest unit that says enough, such as "3 min" or "2 days". */
export function formatDuration(seconds: number): string {
  const minutes = seconds / 60
  if (minutes < 1) {
    return `${Math.round(seconds)} s`
  }
  if (minutes < 60) {
    return `${Math.floor(minutes)} min`
  }
  if (minutes < 48 * 60) {
    return `${Math.floor(minutes / 60)} h`
  }
  return tr('{days} days', { days: Math.floor(minutes / 60 / 24) })
}

export function secondsSince(date: string, now = Date.now()): number {
  return Math.max(0, (now - new Date(date).getTime()) / 1000)
}
