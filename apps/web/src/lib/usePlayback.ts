import { useCallback, useEffect, useState } from 'react'

export const JUMP_SECONDS = 5

/** A moment that moves on its own while playing, with the space bar and the arrows to drive it. */
export function usePlayback(end: number, start = 0) {
  const [seconds, setSeconds] = useState(start)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)

  useEffect(() => {
    if (!playing || end === 0) {
      return
    }
    let previous = performance.now()
    let request = requestAnimationFrame(function step(now) {
      const elapsed = ((now - previous) / 1000) * speed
      previous = now
      setSeconds((current) => Math.min(current + elapsed, end))
      request = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(request)
  }, [playing, speed, end])

  useEffect(() => {
    if (playing && end > 0 && seconds >= end) {
      setPlaying(false)
    }
  }, [playing, seconds, end])

  const seek = useCallback((to: number) => setSeconds(Math.min(Math.max(to, 0), end)), [end])

  const togglePlay = useCallback(() => {
    if (!playing && seconds >= end) {
      setSeconds(0)
    }
    setPlaying(!playing)
  }, [playing, seconds, end])

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      // The time bar moves with the arrows by itself, and a button is pressed with the space bar.
      if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) {
        return
      }
      if (event.key === ' ') {
        event.preventDefault()
        togglePlay()
      } else if (event.key === 'ArrowLeft') {
        seek(seconds - JUMP_SECONDS)
      } else if (event.key === 'ArrowRight') {
        seek(seconds + JUMP_SECONDS)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [togglePlay, seek, seconds])

  return { seconds, setSeconds, playing, setPlaying, speed, setSpeed, seek, togglePlay }
}
