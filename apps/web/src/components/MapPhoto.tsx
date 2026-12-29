import { useState } from 'react'
import { mapPhotoUrl } from '../api/maps'

interface MapPhotoProps {
  mapName: string
  className: string
}

/** Photo of a map, next to its name. Nothing shows when the map has none. */
export function MapPhoto({ mapName, className }: MapPhotoProps) {
  const [missing, setMissing] = useState('')
  if (mapName === '' || missing === mapName) {
    return null
  }
  return (
    <img
      src={mapPhotoUrl(mapName)}
      alt=""
      loading="lazy"
      onError={() => setMissing(mapName)}
      className={`bg-slate-200 object-cover print:hidden ${className}`}
    />
  )
}
