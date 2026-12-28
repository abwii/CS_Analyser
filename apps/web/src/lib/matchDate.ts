/** Date and time as most servers write them in file names: 2026-01-11_19-00-00 or 20260111-190000. */
const FILE_NAME_DATE = /(20\d{2})-?(\d{2})-?(\d{2})[_-](\d{2})-?(\d{2})-?(\d{2})/

/**
 * When a match was played, since a demo does not say. Falls back to the date of
 * the file, which is at worst the day it was downloaded.
 */
export function guessMatchDate(file: Pick<File, 'name' | 'lastModified'>): Date {
  const match = FILE_NAME_DATE.exec(file.name)
  if (match) {
    const [year, month, day, hours, minutes, seconds] = match.slice(1).map(Number)
    const date = new Date(year, month - 1, day, hours, minutes, seconds)
    // An impossible date, such as month 13, rolls over instead of failing.
    if (date.getMonth() === month - 1 && date.getDate() === day) {
      return date
    }
  }
  return new Date(file.lastModified)
}

/** Value of a datetime-local input, in the time zone of the browser. */
export function toDateTimeInput(iso: string): string {
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
