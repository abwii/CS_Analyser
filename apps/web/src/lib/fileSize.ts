import { tr } from './i18n'

/** A size as people read it, such as 1.4 GB. */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1e9) {
    return tr('{bytes} GB', { bytes: (bytes / 1e9).toFixed(1) })
  }
  return bytes >= 1e6 ? tr('{bytes} MB', { bytes: Math.round(bytes / 1e6) }) : tr('{bytes} kB', { bytes: Math.ceil(bytes / 1e3) })
}
