import { createHmac } from 'node:crypto'

// Everything here only exists on the machine that runs the tests.
export const DATABASE_SERVER = process.env.E2E_DATABASE_URL ?? 'postgres://cs_analyser:cs_analyser@localhost:5433/postgres'
export const DATABASE_NAME = 'cs_analyser_e2e'
/** The tests empty this Redis database, so it is not the first one. */
export const REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6379/9'

export const SITE_PORT = 15273
export const API_PORT = 18180
export const STORAGE_PORT = 19100
export const SITE_URL = `http://localhost:${SITE_PORT}`

export const JWT_SECRET = 'only-for-the-tests-in-a-browser-0123456789'
export const ADMIN = { email: 'admin@example.test', password: 'only-for-browser-tests' }

/** What the API gives someone who comes back from Steam. */
export function steamToken(steamId: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: steamId, steamId, scope: 'player', iat: now, exp: now + 3600 })}`
  return `${content}.${createHmac('sha256', JWT_SECRET).update(content).digest('base64url')}`
}
