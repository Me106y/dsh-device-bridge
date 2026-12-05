import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { API_PREFIX } from '../protocol.js'
import { loadState } from './state.js'

/**
 * M1a: read-only mirroring of a session that runs on another device.
 *
 * The device that owns the session serves its stored list and history (token
 * authenticated through the bridge). The controlling device creates a stub
 * session, appends the foreign history as native events, and lets the ordinary
 * conversation surface render it.
 */

const SURFACE_TYPES = new Set(['system/message', 'user/message', 'assistant/message', 'tool/result'])
const LOG_TYPES = new Set(['turn/start', 'turn/end', 'step/start', 'step/end', 'tool/call'])

function toInput(event) {
  if (SURFACE_TYPES.has(event.type)) return [event.type, event.data, { surfaceOp: 'append' }]
  if (LOG_TYPES.has(event.type)) return [event.type, event.data]
  return null
}

/** B side: the stored sessions this device can offer, newest metadata first when known. */
export async function listStoredSessions(ctx, { limit = 50 } = {}) {
  const snapshots = await ctx.sessionPersistence.list()
  return snapshots.slice(0, limit).map((snapshot) => ({
    id: snapshot.header.id,
    cwd: snapshot.header.cwd ?? null,
    eventCount: snapshot.eventCount ?? null,
    createdAt: snapshot.header.createdAt ?? null,
    active: Boolean(ctx.sessions.get(snapshot.header.id)),
  }))
}

/** B side: normalize one stored session's log into payloads A can re-append. */
export async function readStoredHistory(ctx, id) {
  const snapshot = await ctx.sessionPersistence.stat(id)
  if (!snapshot) throw Object.assign(new Error('session not found'), { status: 404, code: 'not-found' })
  const handle = await ctx.sessionPersistence.open(id, 'read')
  try {
    const { events } = await handle.read(0)
    const inputs = []
    for (const event of events) {
      const input = toInput(event)
      if (input) inputs.push(input)
    }
    return {
      id,
      header: { cwd: snapshot.header.cwd ?? null },
      total: events.length,
      types: [...new Set(events.map((event) => event.type))],
      inputs,
    }
  } finally {
    await handle.close?.()
  }
}

function deviceOf(state, deviceId) {
  const device = state.devices?.[deviceId]
  if (!device) throw Object.assign(new Error('unknown device'), { status: 404, code: 'not-found' })
  return device
}

async function deviceFetch(device, path, init = {}) {
  if (!device.dns) {
    throw Object.assign(new Error('device has no address'), { status: 400, code: 'bad-request' })
  }
  const raw = String(device.dns ?? '')
  const origin = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  const url = `${origin.replace(/\/+$/, '')}${path}`
  let response
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        accept: 'application/json',
        ...(device.token ? { authorization: `Bearer ${device.token}` } : {}),
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    throw Object.assign(new Error(`cannot reach ${device.name || device.id}: ${error?.message ?? error}`), {
      status: 502,
      code: 'offline',
    })
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw Object.assign(new Error(payload?.error?.message ?? `device answered ${response.status}`), {
      status: response.status,
      code: payload?.error?.code ?? 'bad-request',
    })
  }
  return payload
}

/** A side: ask the peer for its stored sessions. */
export async function listDeviceSessions(deviceId) {
  const device = deviceOf(loadState(), deviceId)
  const payload = await deviceFetch(device, `${API_PREFIX}/remote/sessions`)
  return {
    device: { id: device.id, name: device.name, dns: device.dns },
    sessions: Array.isArray(payload.sessions) ? payload.sessions : [],
  }
}

function placeholderCwd(deviceId, sessionId) {
  const home = process.env.DSH_HOME || join(process.env.HOME ?? '/tmp', '.dsh')
  const digest = createHash('sha256').update(sessionId).digest('hex').slice(0, 12)
  const dir = join(home, 'device-bridge', 'placeholders', String(deviceId), digest)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

/** A side: copy the peer's history into a local stub session and return its id. */
export async function createMirror(ctx, deviceId, remoteSessionId) {
  const device = deviceOf(loadState(), deviceId)
  const history = await deviceFetch(
    device,
    `${API_PREFIX}/remote/sessions/${encodeURIComponent(remoteSessionId)}/history`,
  )
  if (!Array.isArray(history.inputs) || history.inputs.length === 0) {
    throw Object.assign(new Error('the remote session has no renderable history'), { status: 400, code: 'bad-request' })
  }
  const mirrorUrl = new URL('./mirror.js', import.meta.url)
  mirrorUrl.searchParams.set('t', String(Date.now()))
  const mirror = await import(mirrorUrl.href)
  const created = await mirror.createStubSession(ctx, {
    cwd: placeholderCwd(deviceId, remoteSessionId),
  })
  try {
    mirror.appendStubEvents(created.sessionId, history.inputs)
  } catch (error) {
    mirror.disposeStub(created.sessionId)
    throw error
  }
  const title = `${device.name || device.id} · ${basename(history.header?.cwd ?? '') || remoteSessionId.slice(0, 8)}`
  return {
    sessionId: created.sessionId,
    device: { id: device.id, name: device.name },
    remoteSessionId,
    events: history.inputs.length,
    title,
  }
}
