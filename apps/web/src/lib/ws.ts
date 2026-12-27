export function buildWebSocketUrl(path: string): string {
  // VITE_API_BASE_URL may be absolute (local dev) or a same-origin path like
  // "/api" (production), which resolves against the page's own origin.
  const httpUrl = new URL(`${import.meta.env.VITE_API_BASE_URL ?? ''}${path}`, window.location.origin)
  return httpUrl.href.replace(/^http/, 'ws')
}
