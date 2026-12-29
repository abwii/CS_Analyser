import { useEffect, useRef, useState } from 'react'
import { createMap, deleteMap, fetchMaps, updateMap, updateMapCalibration, uploadMapImage } from '../api/maps'
import type { MapLevel } from '../api/maps'
import type { CompetitiveMap } from '../types'
import { tr } from '../lib/i18n'

interface EditState {
  id: string
  name: string
  active: boolean
}

interface CalibrationState {
  id: string
  minX: string
  maxX: string
  minY: string
  maxY: string
}

function toCalibrationState(map: CompetitiveMap): CalibrationState {
  return {
    id: map.id,
    minX: map.bounds ? String(map.bounds.minX) : '',
    maxX: map.bounds ? String(map.bounds.maxX) : '',
    minY: map.bounds ? String(map.bounds.minY) : '',
    maxY: map.bounds ? String(map.bounds.maxY) : '',
  }
}

export function MapsCrud() {
  const [maps, setMaps] = useState<CompetitiveMap[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [newName, setNewName] = useState('')
  const [newActive, setNewActive] = useState(true)

  const [editing, setEditing] = useState<EditState | null>(null)

  const [calibrating, setCalibrating] = useState<CalibrationState | null>(null)
  const [calibrationError, setCalibrationError] = useState<string | null>(null)
  const [uploadingImage, setUploadingImage] = useState<{ mapId: string; level: MapLevel } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function loadMaps() {
    setLoading(true)
    setError(null)
    fetchMaps()
      .then(setMaps)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load maps')))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadMaps()
  }, [])

  function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    if (!newName.trim()) {
      return
    }
    createMap({ name: newName.trim(), active: newActive })
      .then(() => {
        setNewName('')
        setNewActive(true)
        loadMaps()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to create map')))
  }

  function startEdit(map: CompetitiveMap) {
    setEditing({ id: map.id, name: map.name, active: map.active })
  }

  function handleSaveEdit() {
    if (!editing) {
      return
    }
    updateMap(editing.id, { name: editing.name.trim(), active: editing.active })
      .then(() => {
        setEditing(null)
        loadMaps()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to update map')))
  }

  function handleDelete(id: string) {
    if (!window.confirm(tr('Delete this map'))) {
      return
    }
    deleteMap(id)
      .then(loadMaps)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to delete map')))
  }

  function startCalibrate(map: CompetitiveMap) {
    setCalibrationError(null)
    setCalibrating(toCalibrationState(map))
  }

  function handleImageButtonClick(mapId: string, level: MapLevel) {
    setUploadingImage({ mapId, level })
    fileInputRef.current?.click()
  }

  function handleImageSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !uploadingImage) {
      return
    }
    uploadMapImage(uploadingImage.mapId, uploadingImage.level, file)
      .then(loadMaps)
      .catch((err: unknown) => setCalibrationError(err instanceof Error ? err.message : tr('failed to upload radar image')))
      .finally(() => setUploadingImage(null))
  }

  function handleSaveCalibration() {
    if (!calibrating) {
      return
    }
    const minX = Number(calibrating.minX)
    const maxX = Number(calibrating.maxX)
    const minY = Number(calibrating.minY)
    const maxY = Number(calibrating.maxY)

    if ([minX, maxX, minY, maxY].some((value) => Number.isNaN(value))) {
      setCalibrationError(tr('all four bounds must be numbers'))
      return
    }
    if (minX >= maxX || minY >= maxY) {
      setCalibrationError(tr('minX must be less than maxX, and minY less than maxY'))
      return
    }

    updateMapCalibration(calibrating.id, { minX, maxX, minY, maxY })
      .then(() => {
        setCalibrating(null)
        setCalibrationError(null)
        loadMaps()
      })
      .catch((err: unknown) => setCalibrationError(err instanceof Error ? err.message : tr('failed to save calibration')))
  }

  return (
    <div className="card">
      <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleImageSelected} />

      <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 border-b border-line p-4">
        <div className="flex flex-col">
          <label htmlFor="new-map-name" className="text-xs font-medium text-muted">
            {tr('Map name')}
          </label>
          <input
            id="new-map-name"
            type="text"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            className="mt-1 field"
            placeholder="de_mirage"
          />
        </div>
        <label className="flex items-center gap-2 pb-1.5 text-sm text-body">
          <input
            type="checkbox"
            checked={newActive}
            onChange={(event) => setNewActive(event.target.checked)}
            className="h-4 w-4 rounded border-line-strong"
          />
          {tr('Active')}
        </label>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!newName.trim()}
        >
          {tr('Add map')}
        </button>
      </form>

      {loading && <p className="px-4 py-3 text-sm text-muted">{tr('Loading')}</p>}
      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}

      <ul>
        {maps.map((map) => (
          <li key={map.id} className="border-b border-line last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              {editing?.id === map.id ? (
                <>
                  <div className="flex flex-1 items-center gap-3">
                    <input
                      type="text"
                      value={editing.name}
                      onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                      className="field"
                    />
                    <label className="flex items-center gap-2 text-sm text-body">
                      <input
                        type="checkbox"
                        checked={editing.active}
                        onChange={(event) => setEditing({ ...editing, active: event.target.checked })}
                        className="h-4 w-4 rounded border-line-strong"
                      />
                      {tr('Active')}
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      className="btn btn-primary"
                    >
                      {tr('Save')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      className="btn"
                    >
                      {tr('Cancel')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-3">
                    {map.imageUrl ? (
                      <img src={map.imageUrl} alt="" className="h-8 w-8 rounded bg-radar object-cover" />
                    ) : (
                      <span className={`h-2.5 w-2.5 rounded-full ${map.active ? 'bg-good' : 'bg-line-strong'}`} />
                    )}
                    <span className="text-sm text-ink">{map.name}</span>
                    <span className="text-xs text-muted">
                      {map.imageFromGame ? tr('Radar of the game, kept up to date') : map.imageUrl ? tr('Uploaded radar') : tr('No radar yet')}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => (calibrating?.id === map.id ? setCalibrating(null) : startCalibrate(map))}
                      className="btn"
                    >
                      {tr('Radar')}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(map)}
                      className="btn"
                    >
                      {tr('Edit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(map.id)}
                      className="btn btn-danger"
                    >
                      {tr('Delete')}
                    </button>
                  </div>
                </>
              )}
            </div>

            {calibrating?.id === map.id && (
              <div className="space-y-3 border-t border-line bg-sunken px-4 py-3">
                {calibrationError && <p className="text-sm text-bad">{calibrationError}</p>}

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleImageButtonClick(map.id, 'upper')}
                    className="btn btn-sm"
                  >
                    {map.imageUrl ? tr('Replace radar image') : tr('Upload radar image')}
                  </button>
                  {map.hasLowerLevel && (
                    <button
                      type="button"
                      onClick={() => handleImageButtonClick(map.id, 'lower')}
                      className="btn btn-sm"
                    >
                      {map.lowerImageUrl ? tr('Replace lower level image') : tr('Upload lower level image')}
                    </button>
                  )}
                  <span className="text-xs text-muted">{tr('PNG, JPEG or WebP, up to 8 MiB')}</span>
                </div>

                <p className="text-xs text-muted">
                  {tr('Radars of the game come with their coordinates: nothing to do for them. Upload an image to use yours instead, and give the game coordinates of its edges if it is not cut like the one of the game.')}
                </p>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(['minX', 'maxX', 'minY', 'maxY'] as const).map((field) => (
                    <div key={field} className="flex flex-col">
                      <label htmlFor={`calibration-${map.id}-${field}`} className="text-xs font-medium text-muted">
                        {field}
                      </label>
                      <input
                        id={`calibration-${map.id}-${field}`}
                        type="number"
                        value={calibrating[field]}
                        onChange={(event) => setCalibrating({ ...calibrating, [field]: event.target.value })}
                        className="mt-1 field"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSaveCalibration}
                    className="btn btn-primary"
                  >
                    {tr('Save calibration')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalibrating(null)}
                    className="btn"
                  >
                    {tr('Close')}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
        {!loading && maps.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">{tr('No maps configured')}</li>}
      </ul>
    </div>
  )
}
