import { createHash, randomUUID } from 'node:crypto'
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
    const entries = []
    for (const event of events) {
      const input = toInput(event)
      if (input) entries.push({ seq: event.seq, input })
    }
    return {
      id,
      header: { cwd: snapshot.header.cwd ?? null },
      total: events.length,
      types: [...new Set(events.map((event) => event.type))],
      entries,
      inputs: entries.map((entry) => entry.input),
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

/** B side: admit one prompt through the ordinary Session controller (resumes cold sessions). */
export async function promptLocal(ctx, id, text, mode = 'queue') {
  const controller = ctx.get?.('sessionController')
  if (!controller?.prompt) {
    throw Object.assign(new Error('session controller is unavailable on this host'), { status: 501, code: 'bad-request' })
  }
  await controller.prompt({
    requestId: randomUUID(),
    sessionId: id,
    mode: mode === 'steer' ? 'steer' : 'queue',
    content: [{ type: 'text', text }],
  }, new AbortController().signal)
  return { accepted: true }
}

/** B side: cancel the active turn without dropping queued input. */
export async function cancelLocal(ctx, id) {
  const controller = ctx.get?.('sessionController')
  if (!controller?.cancel) {
    throw Object.assign(new Error('session controller is unavailable on this host'), { status: 501, code: 'bad-request' })
  }
  return controller.cancel({ sessionId: id })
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

/** Per-mirror polling state; M1b refreshes history instead of streaming. */
const MIRRORS = Symbol.for('dsh-device-bridge.mirrors')
const mirrors = (globalThis[MIRRORS] ??= new Map())

async function promptRemote(target, text, mode) {
  return deviceFetch(target.device, `${API_PREFIX}/remote/sessions/${encodeURIComponent(target.remoteSessionId)}/prompt`, {
    method: 'POST',
    body: JSON.stringify({ text, mode }),
  })
}

async function cancelRemote(target) {
  return deviceFetch(target.device, `${API_PREFIX}/remote/sessions/${encodeURIComponent(target.remoteSessionId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

function startPolling(ctx, localSessionId, target, fromSeq) {
  if (mirrors.has(localSessionId)) return
  const state = { lastSeq: fromSeq, timer: null, stopped: false }
  mirrors.set(localSessionId, state)
  state.timer = setInterval(async () => {
    if (state.stopped) return
    try {
      const url = `${API_PREFIX}/remote/sessions/${encodeURIComponent(target.remoteSessionId)}/history`
      const history = await deviceFetch(target.device, url)
      const entries = Array.isArray(history.entries) ? history.entries : []
      const fresh = entries.filter((entry) => (entry.seq ?? -1) > state.lastSeq)
      const mirrorUrl = new URL('./mirror.js', import.meta.url)
      mirrorUrl.searchParams.set('t', String(Date.now()))
      const mirror = await import(mirrorUrl.href)
      if (fresh.length === 0) {
        mirror.notePoll(localSessionId)
        return
      }
      mirror.appendStubEvents(localSessionId, fresh.map((entry) => entry.input))
      state.lastSeq = fresh[fresh.length - 1].seq
      mirror.notePoll(localSessionId)
    } catch (error) {
      try {
        const mirrorUrl = new URL('./mirror.js', import.meta.url)
        mirrorUrl.searchParams.set('t', String(Date.now()))
        const mirror = await import(mirrorUrl.href)
        mirror.notePoll(localSessionId, { error: String(error?.message ?? error) })
      } catch {}
    }
  }, 1500)
  state.timer.unref?.()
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
  const entries = Array.isArray(history.entries)
    ? history.entries
    : (history.inputs ?? []).map((input, index) => ({ seq: index, input }))
  const lastSeq = entries.reduce((max, entry) => Math.max(max, entry.seq ?? 0), -1)

  const target = { device, remoteSessionId }
  mirror.setStubHooks(created.sessionId, {
    prompt: (text, mode) => promptRemote(target, text, mode).catch(() => {}),
    cancel: () => cancelRemote(target).catch(() => {}),
  })
  startPolling(ctx, created.sessionId, target, lastSeq)

  const title = `${device.name || device.id} · ${basename(history.header?.cwd ?? '') || remoteSessionId.slice(0, 8)}`
  return {
    sessionId: created.sessionId,
    device: { id: device.id, name: device.name },
    remoteSessionId,
    events: entries.length,
    title,
  }
}
