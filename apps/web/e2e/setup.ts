import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { deflateSync } from 'node:zlib'
import pg from 'pg'
import { build, preview } from 'vite'
import { HOME, MAPS, RIVALS, TEAM_NAMES, makeDemo } from './data.ts'
import type { DemoData } from './data.ts'
import { ADMIN, API_PORT, DATABASE_NAME, DATABASE_SERVER, JWT_SECRET, REDIS_URL, SITE_PORT, SITE_URL, STORAGE_PORT } from './environment.ts'

const API_URL = `http://localhost:${API_PORT}`
const WEB_FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const API_FOLDER = path.resolve(WEB_FOLDER, '../api')
const BINARY = path.join(API_FOLDER, 'bin', process.platform === 'win32' ? 'api-e2e.exe' : 'api-e2e')
const OUTPUT = path.join(WEB_FOLDER, 'dist/e2e')

const DAY = 24 * 60 * 60 * 1000
const dateFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString()

const databaseUrl = () => {
  const url = new URL(DATABASE_SERVER)
  url.pathname = DATABASE_NAME
  return url
}

async function withDatabase(url: string, work: (client: pg.Client) => Promise<void>) {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    await work(client)
  } finally {
    await client.end()
  }
}

/** The pages kept from an earlier run would show other numbers. */
function emptyRedis(): Promise<void> {
  const { hostname, port, pathname } = new URL(REDIS_URL)
  return new Promise((resolve, reject) => {
    const socket = connect(Number(port || 6379), hostname, () => socket.end(`SELECT ${pathname.slice(1) || 0}\r\nFLUSHDB\r\nQUIT\r\n`))
    socket.on('error', reject).on('close', () => resolve()).resume()
  })
}

/** A plain dark square, in place of the radar of the game. */
function radarImage(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const content = Buffer.concat([Buffer.from(type), data])
    let crc = 0xffffffff
    for (const byte of content) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
      }
    }
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    check.writeUInt32BE(~crc >>> 0)
    return Buffer.concat([length, content, check])
  }
  const size = 1024
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // Bits for each grey.
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc((size + 1) * size, 40).map((byte, index) => (index % (size + 1) ? byte : 0)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Answers what the API asks the file storage and the queue. */
function startStorage(files: Map<string, Buffer>) {
  const server = createServer((request, response) => {
    if (request.method === 'POST') {
      response.setHeader('Content-Type', 'application/x-amz-json-1.0')
      response.end(JSON.stringify({ Attributes: { ApproximateNumberOfMessages: '0', ApproximateNumberOfMessagesNotVisible: '0' } }))
      return
    }
    const file = files.get(new URL(request.url ?? '/', API_URL).pathname.replace(/^\/demos\//, ''))
    if (!file) {
      response.writeHead(404).end()
      return
    }
    const range = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '')
    if (range) {
      const [start, end] = [Number(range[1]), Number(range[2])]
      response.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${file.length}` }).end(file.subarray(start, end + 1))
      return
    }
    response.end(file)
  })
  return new Promise<typeof server>((resolve) => server.listen(STORAGE_PORT, () => resolve(server)))
}

function startApi() {
  const storage = `http://localhost:${STORAGE_PORT}`
  const database = databaseUrl()
  database.searchParams.set('sslmode', 'disable')
  const api = spawn(BINARY, {
    cwd: path.dirname(BINARY),
    stdio: ['ignore', 'inherit', 'inherit'],
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      PORT: String(API_PORT), DATABASE_URL: database.href, REDIS_URL, JWT_SECRET, ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password,
      AWS_REGION: 'eu-west-1', AWS_ACCESS_KEY_ID: 'none', AWS_SECRET_ACCESS_KEY: 'none', AWS_ENDPOINT_URL: storage, S3_FORCE_PATH_STYLE: 'true',
      S3_BUCKET: 'demos', SQS_QUEUE_URL: `${storage}/queue`, ALLOWED_ORIGINS: SITE_URL, WEB_BASE_URL: SITE_URL, PUBLIC_BASE_URL: `${SITE_URL}/api`,
      // Each test says where it comes from, so that none uses up the requests of another.
      TRUST_PROXY: 'true', MAP_IMAGES_URL: '',
    },
  })
  return api
}

async function waitForApi() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const healthy = await fetch(`${API_URL}/health`).then((response) => response.ok, () => false)
    if (healthy) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('the API did not start')
}

async function insert(client: pg.Client, table: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) {
    return
  }
  const columns = Object.keys(rows[0]).join(', ')
  await client.query(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM json_populate_recordset(NULL::${table}, $1)`, [JSON.stringify(rows)])
}

/** What the worker would have stored. */
async function storeDemos(client: pg.Client, demos: DemoData[]) {
  for (const { demo, tables } of demos) {
    await client.query(
      `INSERT INTO demos (${Object.keys(demo).join(', ')}) VALUES (${Object.keys(demo).map((_, index) => `$${index + 1}`).join(', ')})`,
      Object.values(demo),
    )
    for (const table of ['demo_rounds', 'demo_kills', 'demo_grenades', 'demo_grenade_blinds', 'demo_player_rounds']) {
      await insert(client, table, tables[table])
    }
    // Their keys come from the database.
    for (const table of ['player_positions', 'player_stats']) {
      const columns = Object.keys(tables[table][0]).join(', ')
      await client.query(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM json_populate_recordset(NULL::${table}, $1)`, [JSON.stringify(tables[table])])
    }
  }
  await insert(client, 'game_maps', Object.entries(MAPS).map(([name, { calibration }]) => ({
    name, pos_x: calibration.x, pos_y: calibration.y, scale: calibration.scale, lower_below: name === 'de_nuke' ? -495 : null, checked_at: dateFromNow(0),
  })))
  await client.query(
    `INSERT INTO game_map_images (map_name, kind, image_key, content_type, version, source_path, source_etag)
    SELECT name, kind, 'radar.png', 'image/png', '1', 'none', 'none' FROM game_maps, unnest(ARRAY['radar', 'lower']) kind WHERE kind = 'radar' OR name = 'de_nuke'`,
  )
}

async function call<T>(method: string, route: string, body: unknown, token = ''): Promise<T> {
  const response = await fetch(API_URL + route, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.0.0.1' }, body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error(`${method} ${route} answered ${response.status}: ${await response.text()}`)
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}

/** What the captain would have typed, sent as the site sends it. */
async function fillTeams(client: pg.Client) {
  const { token } = await call<{ token: string }>('POST', '/auth/login', ADMIN)
  await call('POST', '/teams', { name: TEAM_NAMES.home, members: HOME }, token)
  await call('POST', '/teams', { name: TEAM_NAMES.rivals, members: RIVALS, ownerTeamId: '1' }, token)
  await client.query("UPDATE team_members SET role = CASE steamid WHEN $1 THEN 'captain' ELSE 'player' END WHERE team_id = 1", [HOME[0]])
  await client.query('INSERT INTO demo_access (demo_id, team_id) SELECT id, 1 FROM demos ON CONFLICT DO NOTHING')
  await call('POST', '/teams/1/strats/starter', { mapName: 'de_mirage' }, token)
  await call('POST', '/teams/1/matches', {
    opponentId: '2', scheduledAt: dateFromNow(3), format: 'BO3', vetoOrder: 'esl', startsVeto: true, maps: ['de_mirage', 'de_nuke'],
  }, token)
  await call('PUT', '/teams/1/matches/1/instructions', [
    { side: 't', text: 'Take the middle of the map before anything else, then wait for their rotation' },
    { side: 'ct', text: 'Two players on the second bombsite' },
  ], token)
  await call('POST', '/teams/1/seasons', { competition: 'A league with a long name', name: 'Season 1', startsOn: dateFromNow(-60).slice(0, 10), endsOn: dateFromNow(60).slice(0, 10), fill: true }, token)
  await call('POST', '/teams/1/practices', {
    scheduledAt: dateFromNow(1), opponent: TEAM_NAMES.rivals, mapName: 'de_mirage', goal: 'Trade the first death', measure: 'openings', program: [{ title: 'Opening duels', detail: 'In pairs', minutes: 20, stratId: '1' }],
  }, token)
  await call('POST', '/teams/1/goals', { stat: 'openings', target: 60, dueOn: dateFromNow(30).slice(0, 10) }, token)
  await call('POST', '/teams/1/notes', { demoId: '1', round: 2, seconds: 12, playerId: HOME[0], text: 'Look at the timing of this peek', shapes: [{ kind: 'arrow', x: 0, y: 0, toX: 500, toY: 300, lower: false }] }, token)
  await call('POST', '/teams/1/grenade-book', { demoId: '1', number: 1, name: 'A grenade with a name that says everything', note: 'Aim at the corner' }, token)
}

export default async function setup() {
  const demos = [
    makeDemo(1, 'de_mirage', dateFromNow(-20), 'official'),
    makeDemo(2, 'de_mirage', dateFromNow(-12), 'official'),
    makeDemo(3, 'de_nuke', dateFromNow(-5), 'scrim'),
    makeDemo(4, 'de_mirage', dateFromNow(-1), 'official'),
  ]
  const files = new Map(demos.map((demo) => [demo.replayKey, demo.replay]))
  files.set('radar.png', radarImage())

  await Promise.all([
    withDatabase(DATABASE_SERVER, async (client) => {
      await client.query(`DROP DATABASE IF EXISTS ${DATABASE_NAME} WITH (FORCE)`)
      await client.query(`CREATE DATABASE ${DATABASE_NAME}`)
    }),
    emptyRedis(),
    promisify(execFile)('go', ['build', '-o', BINARY, '.'], { cwd: API_FOLDER }),
    (async () => {
      process.env.VITE_API_BASE_URL = '/api'
      await build({ root: WEB_FOLDER, logLevel: 'warn', build: { outDir: OUTPUT, emptyOutDir: true, reportCompressedSize: false } })
    })(),
  ])
  const storage = await startStorage(files)
  const api = startApi()
  const stop = () => {
    api.kill()
    storage.close()
    storage.closeAllConnections()
  }
  try {
    await waitForApi()
    await withDatabase(databaseUrl().href, async (client) => {
      await storeDemos(client, demos)
      await fillTeams(client)
    })
  } catch (error) {
    stop()
    throw error
  }
  // The API is on the same address as the site, as in production.
  const site = await preview({
    root: WEB_FOLDER, logLevel: 'warn', build: { outDir: OUTPUT },
    preview: { port: SITE_PORT, strictPort: true, proxy: { '/api': { target: API_URL, ws: true, rewrite: (route) => route.replace(/^\/api/, '') } } },
  })

  return async () => {
    await site.close()
    stop()
  }
}
