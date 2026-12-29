import { getSessionToken } from '../lib/auth'
import { tr, trRefusal } from '../lib/i18n'

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

function authHeaders(token = getSessionToken()): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

// The Go API writes errors as a plain text body (http.Error), e.g. "minX
// must be less than maxX" or "cannot delete the last admin account" -
// surface that instead of a bare status code, since admin screens display
// thrown error messages directly to the user.
async function ensureOk(response: Response, path: string): Promise<void> {
  if (response.ok) {
    return
  }
  const body = (await response.text().catch(() => '')).trim()
  throw new Error(trRefusal(body) || tr('request to {path} failed with status {status}', { path, status: response.status }))
}

export async function apiGet<T>(path: string, token?: string | null): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: authHeaders(token),
  })
  await ensureOk(response, path)
  return response.json() as Promise<T>
}

export async function apiGetFile(path: string, token?: string | null): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}${path}`, { headers: authHeaders(token) })
  await ensureOk(response, path)
  return response.blob()
}

export async function apiSend<T>(path: string, method: string, body: unknown, token?: string | null): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      ...authHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  await ensureOk(response, path)
  return (response.status === 202 || response.status === 204 ? undefined : await response.json()) as T
}

export async function apiUpload<T>(path: string, file: File, fields: Record<string, string> = {}): Promise<T> {
  const formData = new FormData()
  // The API reads the form as it comes: the fields have to precede the file.
  for (const [name, value] of Object.entries(fields)) {
    formData.append(name, value)
  }
  formData.append('file', file)
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: authHeaders(),
    body: formData,
  })
  await ensureOk(response, path)
  return response.json() as Promise<T>
}

export async function apiDelete(path: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'DELETE',
    headers: authHeaders(),
  })
  await ensureOk(response, path)
}
