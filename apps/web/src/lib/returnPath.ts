const STORAGE_KEY = 'cs_analyser_return_path'

/** Remembers the page to come back to after signing in with Steam. */
export function rememberReturnPath(path: string): void {
  sessionStorage.setItem(STORAGE_KEY, path)
}

export function takeReturnPath(): string | null {
  const path = sessionStorage.getItem(STORAGE_KEY)
  sessionStorage.removeItem(STORAGE_KEY)
  return path
}
