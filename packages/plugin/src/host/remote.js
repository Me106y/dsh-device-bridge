import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep, isAbsolute } from 'node:path'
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

/** Recursively replace one string prefix in JSON-like event data. */
export function rewriteValue(value, from, to) {
  if (!from || from === to) return value
  if (typeof value === 'string') return value.split(from).join(to)
  if (Array.isArray(value)) return value.map((item) => rewriteValue(item, from, to))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = rewriteValue(item, from, to)
    return out
  }
  return value
}

/** File paths referenced by event data, restricted to one root. */
export function filePathsIn(value, root, out = new Set()) {
  if (typeof value === 'string') {
    if (root && value.startsWith(`${root}/`) && !value.includes('\n')) out.add(value)
    return out
  }
  if (Array.isArray(value)) { for (const item of value) filePathsIn(item, root, out); return out }
  if (value && typeof value === 'object') { for (const item of Object.values(value)) filePathsIn(item, root, out) }
  return out
}

function prepareInput(input, mapping) {
  if (!mapping?.from || !mapping?.to) return input
  const [type, data, opts] = input
  return opts
    ? [type, rewriteValue(data, mapping.from, mapping.to), rewriteValue(opts, mapping.from, mapping.to)]
    : [type, rewriteValue(data, mapping.from, mapping.to)]
}

/** Copy referenced remote files into the placeholder workspace (best effort). */
function prefetchFiles(device, remoteSessionId, mapping, paths) {
  if (!mapping?.from || !mapping?.to || paths.length === 0) return
  void (async () => {
    for (const path of [...paths].slice(0, 8)) {
      try {
        const { bytes } = await fetchDeviceFile(device.id, remoteSessionId, path)
        const rel = path.slice(mapping.from.length).replace(/^[\\/]+/, '')
        if (rel.split(/[\\/]/).includes('..')) continue
        const dest = join(mapping.to, rel)
        if (!dest.startsWith(`${mapping.to}${sep}`)) continue
        await mkdir(dirname(dest), { recursive: true })
        await writeFile(dest, bytes)
      } catch {
        // A missing or oversized file only loses the preview, not the mirror.
      }
    }
  })()
}

export function normalizeEvent(event) { return toInput(event) }

function toInput(event) {
  if (SURFACE_TYPES.has(event.type)) return [event.type, event.data, { surfaceOp: 'append' }]
  if (LOG_TYPES.has(event.type)) return [event.type, event.data]
  return null
}

/** Latest `session/title` text in the first few hundred events, if any. */
async function titleOf(ctx, id) {
  try {
    const handle = await ctx.sessionPersistence.open(id, 'read')
    try {
      const { events } = await handle.read(0, 400)
      let title = null
      for (const event of events) if (event.type === 'session/title') title = event.data.title
      return title
    } finally {
      await handle.close?.()
    }
  } catch {
    return null
  }
}

/** B side: unique workspaces (session directories) this device can offer. */
export async function listStoredWorkspaces(ctx) {
  const snapshots = await ctx.sessionPersistence.list()
  const counts = new Map()
  for (const snapshot of snapshots) {
    const cwd = snapshot.header.cwd
    if (!cwd) continue
    counts.set(cwd, (counts.get(cwd) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([cwd, count]) => ({ cwd, name: basename(cwd) || cwd, count }))
    .sort((a, b) => b.count - a.count)
}

/** B side: the stored sessions this device can offer, optionally one workspace. */
export async function listStoredSessions(ctx, { limit = 30, cwd = null } = {}) {
  const snapshots = await ctx.sessionPersistence.list()
  const filtered = snapshots
    .filter((snapshot) => !cwd || snapshot.header.cwd === cwd)
    .sort((a, b) => (b.header.createdAt ?? 0) - (a.header.createdAt ?? 0))
    .slice(0, limit)
  return Promise.all(filtered.map(async (snapshot) => ({
    id: snapshot.header.id,
    cwd: snapshot.header.cwd ?? null,
    title: await titleOf(ctx, snapshot.header.id),
    eventCount: snapshot.eventCount ?? null,
    createdAt: snapshot.header.createdAt ?? null,
    active: Boolean(ctx.sessions.get(snapshot.header.id)),
  })))
}

/** B side: create a blank session in one workspace through the Session controller. */
export async function createStoredSession(ctx, cwd) {
  const controller = ctx.get?.('sessionController')
  if (!controller?.create) {
    throw Object.assign(new Error('session controller is unavailable on this host'), { status: 501, code: 'bad-request' })
  }
  const created = await controller.create({ cwd })
  return { sessionId: created.sessionId }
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

const CONTENT_TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

/** B side: bytes of one file inside a session's cwd. */
export async function readSessionFile(ctx, id, requested) {
  if (!requested || !isAbsolute(requested)) {
    throw Object.assign(new Error('an absolute path is required'), { status: 400, code: 'bad-request' })
  }
  const snapshot = await ctx.sessionPersistence.stat(id)
  if (!snapshot) throw Object.assign(new Error('session not found'), { status: 404, code: 'not-found' })
  const cwd = snapshot.header.cwd
  if (!cwd) throw Object.assign(new Error('session has no workspace'), { status: 400, code: 'bad-request' })
  const [root, target] = await Promise.all([realpath(cwd), realpath(requested).catch(() => null)])
  if (!target) throw Object.assign(new Error('file not found'), { status: 404, code: 'not-found' })
  const inside = relative(root, target)
  if (inside.startsWith('..') || isAbsolute(inside)) {
    throw Object.assign(new Error('path escapes the session workspace'), { status: 403, code: 'path-denied' })
  }
  const info = await stat(target)
  if (!info.isFile()) throw Object.assign(new Error('not a file'), { status: 400, code: 'bad-request' })
  if (info.size > 25 * 1024 * 1024) throw Object.assign(new Error('file is too large for preview'), { status: 413, code: 'bad-request' })
  const bytes = await readFile(target)
  return { bytes, contentType: CONTENT_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream' }
}

/** A side: fetch one file's bytes from the peer. */
export async function fetchDeviceFile(deviceId, sessionId, path) {
  const device = deviceOf(loadState(), deviceId)
  const raw = String(device.dns ?? '')
  const origin = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  const url = `${origin.replace(/\/+$/, '')}${API_PREFIX}/remote/sessions/${encodeURIComponent(sessionId)}/file?path=${encodeURIComponent(path)}`
  const response = await fetch(url, {
    headers: {
      ...(device.token ? { authorization: `Bearer ${device.token}` } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    throw Object.assign(new Error(payload?.error?.message ?? `device answered ${response.status}`), {
      status: response.status,
      code: payload?.error?.code ?? 'bad-request',
    })
  }
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') ?? 'application/octet-stream',
  }
}

/** A side: ask the peer for its stored workspaces. */
export async function listDeviceWorkspaces(deviceId) {
  const device = deviceOf(loadState(), deviceId)
  const payload = await deviceFetch(device, `${API_PREFIX}/remote/workspaces`)
  return {
    device: { id: device.id, name: device.name, dns: device.dns },
    workspaces: Array.isArray(payload.workspaces) ? payload.workspaces : [],
  }
}

/** A side: ask the peer for its stored sessions, optionally one workspace. */
export async function listDeviceSessions(deviceId, cwd = null) {
  const device = deviceOf(loadState(), deviceId)
  const query = cwd ? `?cwd=${encodeURIComponent(cwd)}` : ''
  const payload = await deviceFetch(device, `${API_PREFIX}/remote/sessions${query}`)
  return {
    device: { id: device.id, name: device.name, dns: device.dns },
    sessions: Array.isArray(payload.sessions) ? payload.sessions : [],
  }
}

/** Remote (device:session) -> local mirror session, so premirroring is idempotent. */
const MIRROR_BY_REMOTE = Symbol.for('dsh-device-bridge.mirrorByRemote')
const mirrorByRemote = (globalThis[MIRROR_BY_REMOTE] ??= new Map())

/** Device id -> last premirror timestamp. */
const PREMIRROR_AT = Symbol.for('dsh-device-bridge.premirrorAt')
const premirrorAt = (globalThis[PREMIRROR_AT] ??= new Map())

/** Live SSE watchers per remote session, and pending approval decisions. */
const APPROVALS = Symbol.for('dsh-device-bridge.approvals')
const approvalState = (globalThis[APPROVALS] ??= {
  watchers: new Map(),
  pending: new Map(),
  bridge: false,
})

export function addWatcher(sessionId, send) {
  let set = approvalState.watchers.get(sessionId)
  if (!set) { set = new Set(); approvalState.watchers.set(sessionId, set) }
  set.add(send)
}

export function removeWatcher(sessionId, send) {
  approvalState.watchers.get(sessionId)?.delete(send)
}

/**
 * Install the approval waterfall bridge once. It only takes over when this
 * device has a live watcher for the asking session; otherwise the ordinary
 * local answerers (the B UI) keep their behavior. A timeout or a vanished
 * watcher resolves to `cancelled`, never to a grant.
 */
export function ensureApprovalBridge(ctx) {
  if (approvalState.bridge) return
  approvalState.bridge = true
  ctx.on('approval/request', async (req, next) => {
    const watchers = approvalState.watchers.get(req.agent.session.id)
    if (!watchers || watchers.size === 0) return next()
    const id = randomUUID()
    const decision = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        approvalState.pending.delete(id)
        resolve('cancelled')
      }, 180_000)
      approvalState.pending.set(id, (value) => {
        clearTimeout(timer)
        approvalState.pending.delete(id)
        resolve(value)
      })
      for (const send of watchers) {
        send({
          kind: 'approval',
          id,
          toolName: req.toolName,
          reason: req.reason ?? null,
          displayReason: req.displayReason ?? null,
        })
      }
    })
    return decision
  })
}

export function resolveApproval(id, decision) {
  const resolve = approvalState.pending.get(id)
  if (!resolve) return false
  const allowed = new Set(['allowed-once', 'rejected', 'cancelled', 'unavailable'])
  resolve(allowed.has(decision) ? decision : 'unavailable')
  return true
}

async function postApproval(device, id, decision) {
  return deviceFetch(device, `${API_PREFIX}/remote/approvals/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: JSON.stringify({ decision }),
  })
}

/** Debug: the mirrored session's own event order (seq, type, turn). */
export async function mirrorLog(ctx, localSessionId, limit = 60) {
  const handle = await ctx.sessionPersistence.open(localSessionId, 'read')
  try {
    const { events } = await handle.read(0)
    const rows = events.map((event) => ({
      seq: event.seq,
      type: event.type,
      turn: event.data?.turn ?? null,
      step: event.data?.step ?? null,
    }))
    return { total: rows.length, head: rows.slice(0, limit), tail: rows.slice(-limit) }
  } finally {
    await handle.close?.()
  }
}

/** Test/debug: download one file into a mirror placeholder and report where it landed. */
export async function downloadForMirror(localSessionId, path) {
  const state = mirrors.get(localSessionId)
  if (!state?.mapping?.from) throw Object.assign(new Error('unknown mirror'), { status: 404, code: 'not-found' })
  const { bytes } = await fetchDeviceFile(state.target.device.id, state.target.remoteSessionId, path)
  const rel = path.slice(state.mapping.from.length).replace(/^[\\/]+/, '')
  if (rel.split(/[\\/]/).includes('..')) throw Object.assign(new Error('path escapes'), { status: 403, code: 'path-denied' })
  const dest = join(state.mapping.to, rel)
  await mkdir(dirname(dest), { recursive: true })
  await writeFile(dest, bytes)
  return { dest, bytes: bytes.length }
}

/** A side: show a remote approval in the native surface and return the answer. */
async function handleApproval(ctx, state, message) {
  const mirror = await mirrorModule()
  const stub = mirror.stubSession(state.localSessionId)
  const approval = ctx.get?.('approval')
  let outcome = 'cancelled'
  if (stub && approval?.request) {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        outcome = await approval.request({
          agent: stub,
          toolName: message.toolName,
          ...(message.reason ? { reason: message.reason } : {}),
          ...(message.displayReason ? { displayReason: message.displayReason } : {}),
        })
        break
      } catch {
        // The mirrored turn may not be open yet; wait briefly and retry.
        await new Promise((resolve) => setTimeout(resolve, 800))
      }
    }
  }
  await postApproval(state.target.device, message.id, outcome).catch(() => {})
}

/** Per-mirror connection state surfaced to the Devices page. */
const STATUS = Symbol.for('dsh-device-bridge.status')
const statuses = (globalThis[STATUS] ??= new Map())

function setStatus(localSessionId, patch) {
  const current = statuses.get(localSessionId) ?? {
    localSessionId,
    status: 'connecting',
    lastError: null,
    updatedAt: Date.now(),
  }
  statuses.set(localSessionId, { ...current, ...patch, updatedAt: Date.now() })
}

export function listMirrorStatus() {
  return [...statuses.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Live mirror state: last remote seq and the stream controller. */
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

async function mirrorModule() {
  const url = new URL('./mirror.js', import.meta.url)
  url.searchParams.set('t', String(Date.now()))
  return import(url.href)
}

/** Fetch history once and append everything newer than the recorded seq. */
async function catchUp(state) {
  const history = await deviceFetch(
    state.target.device,
    `${API_PREFIX}/remote/sessions/${encodeURIComponent(state.target.remoteSessionId)}/history`,
  )
  const entries = Array.isArray(history.entries) ? history.entries : []
  const fresh = entries.filter((entry) => (entry.seq ?? -1) > state.lastSeq)
  if (fresh.length === 0) return
  const mirror = await mirrorModule()
  mirror.appendStubEvents(state.localSessionId, fresh.map((entry) => entry.input))
  state.lastSeq = fresh[fresh.length - 1].seq
}

function turnStepOfDurable(input) {
  const [type, data] = input ?? []
  if (type !== 'assistant/message' || !data) return null
  return { turn: data.turn, step: data.step }
}

async function emitEnd(ctx, state, end) {
  const mirror = await mirrorModule()
  await mirror.emitStreamFrame(ctx, state.localSessionId, end.frame)
  const kind = end.frame?.outcome?.kind ?? 'abandoned'
  state.settlements = state.settlements ?? { committed: 0, abandoned: 0 }
  state.settlements[kind] = (state.settlements[kind] ?? 0) + 1
  setStatus(state.localSessionId, { settlements: { ...state.settlements } })
}

async function handleStreamMessage(ctx, state, message) {
  if (message?.kind === 'event') {
    if ((message.seq ?? -1) <= state.lastSeq) return
    const mirror = await mirrorModule()
    const input = prepareInput(message.input, state.mapping)
    const appended = mirror.appendStubEvents(state.localSessionId, [input])
    const paths = filePathsIn(input, state.mapping?.from)
    prefetchFiles(state.target.device, state.target.remoteSessionId, state.mapping, paths)
    state.lastSeq = message.seq
    mirror.notePoll(state.localSessionId)

    // A buffered committed end waits for the durable settlement so the native
    // fold can publish it with a local seq instead of rebaselining.
    const where = turnStepOfDurable(input)
    if (where) {
      const event = appended.find((item) => item.type === 'assistant/message')
      if (event) state.lastAssistant = { turn: where.turn, step: where.step, seq: event.seq }
    }
    const pending = state.pendingEnd
    if (where && pending && pending.turn === where.turn && pending.step === where.step) {
      const event = appended.find((item) => item.type === 'assistant/message')
      if (event) {
        state.pendingEnd = null
        clearTimeout(pending.timer)
        await emitEnd(ctx, state, {
          frame: { ...pending.frame, outcome: { kind: 'committed', eventType: 'assistant/message', seq: event.seq } },
        })
      }
    }
    return
  }
  if (message?.kind === 'approval') {
    await handleApproval(ctx, state, message)
    return
  }
  if (message?.kind === 'frame') {
    const frame = message.frame
    if (!frame) return
    if (frame.type === 'start') {
      state.attempts.set(frame.attemptId, { turn: frame.turn, step: frame.step, revision: frame.revision, index: 0 })
      const mirror = await mirrorModule()
      await mirror.emitStreamFrame(ctx, state.localSessionId, frame)
      return
    }
    if (frame.type === 'chunk') {
      const attempt = state.attempts.get(frame.attemptId)
      if (attempt) attempt.revision = frame.revision
      const mirror = await mirrorModule()
      await mirror.emitStreamFrame(ctx, state.localSessionId, frame)
      return
    }
    if (frame.type === 'end') {
      const attempt = state.attempts.get(frame.attemptId)
      state.attempts.delete(frame.attemptId)
      if (frame.outcome?.kind === 'committed' && attempt) {
        if (state.lastAssistant && state.lastAssistant.turn === attempt.turn && state.lastAssistant.step === attempt.step) {
          const settled = state.lastAssistant
          state.lastAssistant = null
          await emitEnd(ctx, state, {
            frame: { ...frame, outcome: { kind: 'committed', eventType: 'assistant/message', seq: settled.seq } },
          })
          return
        }
        if (state.pendingEnd) {
          clearTimeout(state.pendingEnd.timer)
          await emitEnd(ctx, state, { frame: { ...state.pendingEnd.frame, outcome: { kind: 'abandoned' } } })
        }
        const pending = {
          frame: { ...frame, outcome: { kind: 'abandoned' } },
          turn: attempt.turn,
          step: attempt.step,
          timer: null,
        }
        // If the durable settlement never arrives, retire the transient rows.
        pending.timer = setTimeout(() => {
          if (state.pendingEnd === pending) {
            state.pendingEnd = null
            void emitEnd(ctx, state, { frame: { ...pending.frame, outcome: { kind: 'abandoned' } } }).catch(() => {})
          }
        }, 2_000)
        state.pendingEnd = pending
        return
      }
      const mirror = await mirrorModule()
      await mirror.emitStreamFrame(ctx, state.localSessionId, { ...frame, outcome: { kind: 'abandoned' } })
    }
  }
}

async function consumeStream(ctx, state) {
  const device = state.target.device
  const raw = String(device.dns ?? '')
  const origin = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  const url = `${origin.replace(/\/+$/, '')}${API_PREFIX}/remote/sessions/${encodeURIComponent(state.target.remoteSessionId)}/stream`
  const response = await fetch(url, {
    headers: {
      accept: 'text/event-stream',
      ...(device.token ? { authorization: `Bearer ${device.token}` } : {}),
    },
    signal: state.controller.signal,
  })
  if (!response.ok || !response.body) throw new Error(`stream answered ${response.status}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    let cut
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      const line = block.split('\n').find((item) => item.startsWith('data: '))
      if (!line) continue
      try {
        await handleStreamMessage(ctx, state, JSON.parse(line.slice(6)))
      } catch (error) {
        const mirror = await mirrorModule()
        mirror.notePoll(state.localSessionId, { error: String(error?.message ?? error) })
      }
    }
  }
}

/** Stream a remote session into the mirror; reconnect with catch-up on failure. */
function startStream(ctx, localSessionId, target, fromSeq, mapping) {
  if (mirrors.has(localSessionId)) return
  const state = {
    localSessionId,
    target,
    lastSeq: fromSeq,
    stopped: false,
    controller: new AbortController(),
    attempts: 0,
    mapping,
    attempts: new Map(),
    pendingEnd: null,
  }
  mirrors.set(localSessionId, state)
  const loop = async () => {
    while (!state.stopped) {
      try {
        await catchUp(state)
        setStatus(localSessionId, { status: 'connected', lastError: null })
        await consumeStream(ctx, state)
        state.attempts = 0
      } catch (error) {
        const message = String(error?.message ?? error)
        setStatus(localSessionId, { status: 'retrying', lastError: message })
        if (state.stopped) break
        try {
          const mirror = await mirrorModule()
          mirror.notePoll(localSessionId, { error: message })
        } catch {}
      }
      if (state.stopped) break
      state.attempts += 1
      const delay = Math.min(1000 * 2 ** state.attempts, 15_000)
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
  void loop()
}

async function registerPlaceholder(ctx, device, placeholder, workspaceName) {
  try {
    const registry = ctx.get?.('workspaceRegistry')
    if (!registry?.create) return null
    const workspace = await registry.create(placeholder, `${device.name || device.id} · ${workspaceName}`)
    return workspace?.id ?? null
  } catch {
    return null
  }
}

/** Create a lightweight stub for one remote session (no history until first use). */
async function ensureStub(ctx, device, session) {
  const key = `${device.id}:${session.id}`
  const existing = mirrorByRemote.get(key)
  if (existing) return existing

  const placeholder = placeholderCwd(device.id, session.cwd ?? session.id)
  const workspaceName = basename(session.cwd ?? '') || session.id.slice(0, 8)
  const workspaceId = await registerPlaceholder(ctx, device, placeholder, workspaceName)
  const mirrorUrl = new URL('./mirror.js', import.meta.url)
  mirrorUrl.searchParams.set('t', String(Date.now()))
  const mirror = await import(mirrorUrl.href)
  const created = await mirror.createStubSession(ctx, { cwd: placeholder })

  const title = session.title || t_untitled(session.id)
  try {
    mirror.stubSession(created.sessionId)?.append?.(['session/title', { title, messageSeqs: [], source: 'user' }])
  } catch {}

  const target = { device, remoteSessionId: session.id }
  const mapping = { from: session.cwd ?? null, to: placeholder }
  const recordFailure = (error) => setStatus(created.sessionId, {
    status: 'degraded', lastError: String(error?.message ?? error),
  })
  mirror.setStubHooks(created.sessionId, {
    prompt: (text, mode) => {
      ensureStream(ctx, created.sessionId, target, mapping)
      return promptRemote(target, text, mode)
        .then(() => setStatus(created.sessionId, { lastError: null }))
        .catch(recordFailure)
    },
    cancel: () => cancelRemote(target).catch(recordFailure),
  })
  setStatus(created.sessionId, {
    deviceId: device.id,
    deviceName: device.name,
    remoteSessionId: session.id,
    title,
    status: 'idle',
    workspaceId,
  })
  mirrorByRemote.set(key, created.sessionId)
  return created.sessionId
}

function t_untitled(id) {
  return `会话 ${id.slice(0, 8)}`
}

/** Idempotently start the stream for a stub, catching up history first. */
function ensureStream(ctx, localSessionId, target, mapping) {
  if (mirrors.has(localSessionId)) return
  startStream(ctx, localSessionId, target, -1, mapping)
}

/**
 * Premirror the most recent sessions of one device so the ordinary catalog
 * (host workspace registry + session controller) lists them for WeChat.
 */
export async function premirrorDevice(ctx, deviceId, { perWorkspace = 30, max = 30, force = false } = {}) {
  const device = deviceOf(loadState(), deviceId)
  const last = premirrorAt.get(deviceId) ?? 0
  if (!force && Date.now() - last < 60_000) return { created: 0, skipped: true }
  premirrorAt.set(deviceId, Date.now())

  const { workspaces } = await listDeviceWorkspaces(deviceId)
  let created = 0
  for (const workspace of workspaces) {
    if (created >= max) break
    const { sessions } = await listDeviceSessions(deviceId, workspace.cwd)
    for (const session of sessions.slice(0, perWorkspace)) {
      if (created >= max) break
      if (mirrorByRemote.has(`${device.id}:${session.id}`)) continue
      try {
        await ensureStub(ctx, device, { ...session, cwd: session.cwd ?? workspace.cwd })
        created += 1
      } catch {
        // One bad session must not stop the rest of the catalog.
      }
    }
  }
  return { created, skipped: false }
}

function placeholderCwd(deviceId, sessionId) {
  const home = process.env.DSH_HOME || join(process.env.HOME ?? '/tmp', '.dsh')
  const digest = createHash('sha256').update(sessionId).digest('hex').slice(0, 12)
  const dir = join(home, 'device-bridge', 'placeholders', String(deviceId), digest)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

/** A side: copy the peer's history into a local stub session and return its id. */
export async function createMirror(ctx, deviceId, remoteSessionId, options = {}) {
  const device = deviceOf(loadState(), deviceId)
  let targetSessionId = remoteSessionId
  if (!targetSessionId && options.create && options.cwd) {
    const created = await deviceFetch(device, `${API_PREFIX}/remote/sessions`, {
      method: 'POST',
      body: JSON.stringify({ cwd: options.cwd }),
    })
    targetSessionId = created.sessionId
  }
  if (!targetSessionId) {
    throw Object.assign(new Error('sessionId or cwd is required'), { status: 400, code: 'bad-request' })
  }
  remoteSessionId = targetSessionId
  const history = await deviceFetch(
    device,
    `${API_PREFIX}/remote/sessions/${encodeURIComponent(remoteSessionId)}/history`,
  )
  if (!Array.isArray(history.inputs)) {
    throw Object.assign(new Error('the remote session history is malformed'), { status: 400, code: 'bad-request' })
  }
  const mirrorUrl = new URL('./mirror.js', import.meta.url)
  mirrorUrl.searchParams.set('t', String(Date.now()))
  const mirror = await import(mirrorUrl.href)
  // One placeholder workspace per remote directory, so the native composer has
  // a registered workspace and mirrored sessions from the same directory share it.
  const placeholder = placeholderCwd(deviceId, history.header?.cwd ?? remoteSessionId)
  const created = await mirror.createStubSession(ctx, { cwd: placeholder })
  const workspaceName = basename(history.header?.cwd ?? '') || remoteSessionId.slice(0, 8)
  let workspaceId = null
  try {
    const registry = ctx.get?.('workspaceRegistry')
    if (registry?.create) {
      const workspace = await registry.create(placeholder, `${device.name || device.id} · ${workspaceName}`)
      workspaceId = workspace?.id ?? null
    }
  } catch {
    // A stale or duplicate record is harmless; the session still owns its cwd.
  }
  const entries = Array.isArray(history.entries)
    ? history.entries
    : (history.inputs ?? []).map((input, index) => ({ seq: index, input }))
  const lastSeq = entries.reduce((max, entry) => Math.max(max, entry.seq ?? 0), -1)
  const mapping = { from: history.header?.cwd ?? null, to: created.cwd }
  const rewritten = entries.map((entry) => ({ seq: entry.seq, input: prepareInput(entry.input, mapping) }))
  try {
    mirror.appendStubEvents(created.sessionId, rewritten.map((entry) => entry.input))
    const paths = new Set()
    for (const entry of rewritten) filePathsIn(entry.input, mapping.from, paths)
    prefetchFiles(device, remoteSessionId, mapping, paths)
  } catch (error) {
    mirror.disposeStub(created.sessionId)
    throw error
  }

  const target = { device, remoteSessionId }
  setStatus(created.sessionId, { deviceId: device.id, deviceName: device.name, remoteSessionId, status: 'connecting' })
  const recordFailure = (error) => setStatus(created.sessionId, {
    status: 'degraded',
    lastError: String(error?.message ?? error),
  })
  mirror.setStubHooks(created.sessionId, {
    prompt: (text, mode) => promptRemote(target, text, mode)
      .then(() => setStatus(created.sessionId, { lastError: null }))
      .catch(recordFailure),
    cancel: () => cancelRemote(target)
      .then(() => setStatus(created.sessionId, { lastError: null }))
      .catch(recordFailure),
  })
  startStream(ctx, created.sessionId, target, lastSeq, mapping)

  const title = `${device.name || device.id} · ${workspaceName}`
  try {
    const session = mirror.stubSession(created.sessionId)
    session?.append?.(['session/title', { title, messageSeqs: [], source: 'user' }])
  } catch {
    // The title plugin may not be composed; the tree then keeps its fallback.
  }
  return {
    sessionId: created.sessionId,
    device: { id: device.id, name: device.name },
    remoteSessionId,
    workspaceId,
    events: rewritten.length,
    title,
  }
}
