// The Tailscale CLI binary falls back to launching the GUI when TERM is absent,
// and a macOS app process has no TERM. Set a placeholder before any spawn.
if (!process.env.TERM) process.env.TERM = 'dumb'

import { createHash, randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import {
  API_PREFIX,
  PAIRING_TTL_MS,
  PATHS,
  PLUGIN_VERSION,
  PROTOCOL_VERSION,
  ROUTE_PREFIX,
} from '../protocol.js'
import { existsSync } from 'node:fs'
import { discoverDevices, tailscaleCandidates, tailscaleInfo, tailscaleInstalled } from './discovery.js'
import { isLoopback, readJson, requestPath, sendError, sendJson } from './http.js'
import { getInstallJob, installSupported, startInstall } from './tailscale-install.js'

/** M1 remote mirroring loaded with a cache-busting suffix like mirror.js. */
async function loadRemote() {
  const url = new URL('./remote.js', import.meta.url)
  url.searchParams.set('t', String(Date.now()))
  return import(url.href)
}

/**
 * The probe module is imported with a cache-busting suffix so its code can be
 * iterated without restarting the app; its stub registry lives on globalThis.
 */
async function loadMirror() {
  const url = new URL('./mirror.js', import.meta.url)
  url.searchParams.set('t', String(Date.now()))
  return import(url.href)
}
import { loadState, statePath, updateState } from './state.js'

export const name = 'dsh-device-bridge'

const CAPABILITIES = Object.freeze(['handshake', 'devices'])

function accountHash(login) {
  if (!login) return null
  return createHash('sha256').update(String(login)).digest('hex').slice(0, 16)
}

function deviceName(config) {
  return (config?.deviceName && String(config.deviceName).trim()) || hostname()
}

async function handshake(config) {
  const state = loadState()
  let account = null
  let accountHashValue = null
  try {
    const info = await tailscaleInfo()
    account = info.self.login
    accountHashValue = accountHash(info.self.login)
  } catch {
    // Tailscale is optional for a local handshake; the caller sees nulls.
  }
  return {
    protocol: PROTOCOL_VERSION,
    pluginVersion: PLUGIN_VERSION,
    deviceId: state.deviceId,
    name: deviceName(config),
    account,
    accountHash: accountHashValue,
    attachEnabled: state.attach?.enabled !== false,
    capabilities: CAPABILITIES,
  }
}

function mergeDevices(state, discovered, config) {
  const byId = new Map()
  for (const device of Object.values(state.devices ?? {})) {
    byId.set(device.id, {
      id: device.id,
      name: device.name,
      account: device.account ?? null,
      dns: device.dns ?? null,
      pluginVersion: device.pluginVersion ?? null,
      lastSeen: device.lastSeen ?? null,
      paired: true,
      online: false,
    })
  }
  const now = Date.now()
  for (const device of discovered) {
    byId.set(device.id, { ...byId.get(device.id), ...device, online: true, lastSeen: now })
  }
  if (discovered.length > 0) {
    updateState((next) => {
      next.devices = next.devices ?? {}
      for (const device of discovered) {
        const previous = next.devices[device.id] ?? {}
        next.devices[device.id] = {
          ...previous,
          id: device.id,
          name: device.name ?? previous.name,
          account: device.account ?? previous.account,
          // Keep a paired origin (scheme included); discovery reports a bare DNS name.
          dns: previous.dns ?? device.dns,
          pluginVersion: device.pluginVersion ?? previous.pluginVersion,
          lastSeen: now,
        }
      }
      return next
    })
  }
  byId.set(state.deviceId, {
    ...byId.get(state.deviceId),
    id: state.deviceId,
    name: deviceName(config),
    current: true,
    online: true,
  })
  return [...byId.values()]
    .sort((a, b) => Number(b.current) - Number(a.current) || (b.lastSeen ?? 0) - (a.lastSeen ?? 0))
}

function unauthorized(res) {
  sendError(res, 401, 'unauthorized', 'This route is local-only.')
}

export async function dispatch(req, res, config, ctx) {
  const { pathname } = requestPath(req)
  const method = req.method ?? 'GET'
  const state = loadState()
  const local = isLoopback(req)

  try {
    if (method === 'GET' && pathname === PATHS.handshake) {
      sendJson(res, 200, await handshake(config))
      return
    }

    if (method === 'GET' && pathname === PATHS.devices) {
      if (!local) return void unauthorized(res)
      let discovered = []
      let discoveryError = null
      try {
        discovered = await discoverDevices()
      } catch (error) {
        discoveryError = String(error?.message ?? error)
      }
      const devices = mergeDevices(state, discovered, config)
      // Keep the WeChat catalog warm: nearby online devices expose their recent
      // sessions as local stubs without waiting for an explicit open.
      for (const device of devices) {
        if (device.online && device.paired && !device.current) {
          loadRemote().then((module) => module.premirrorDevice(ctx, device.id)).catch(() => {})
        }
      }
      sendJson(res, 200, {
        devices,
        discovery: { provider: 'tailscale', error: discoveryError },
      })
      return
    }

    const revokeMatch = /^\/dsh-device-bridge\/v1\/devices\/([^/]+)\/revoke$/.exec(pathname)
    if (method === 'POST' && revokeMatch) {
      if (!local) return void unauthorized(res)
      updateState((next) => {
        if (next.devices) delete next.devices[decodeURIComponent(revokeMatch[1])]
        return next
      })
      sendJson(res, 200, { ok: true })
      return
    }

    // Local view of this device: identity, attach switch, paired peers.
    // Tailscale status and the one command the operator must run.
    if (method === 'GET' && pathname === `${API_PREFIX}/tailscale`) {
      if (!local) return void unauthorized(res)
      const port = process.env.DSH_DEVICE_BRIDGE_PORT || req.socket?.localPort || 3080
      const command = `tailscale serve --bg --set-path /dsh-device-bridge http://127.0.0.1:${port}`
      try {
        const info = await tailscaleInfo({ force: true })
        const origin = info.self.dns ? `https://${info.self.dns}` : null
        let reachable = false
        if (origin) {
          try {
            const response = await fetch(`${origin}${PATHS.handshake}`, {
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout(3_000),
            })
            const body = await response.json().catch(() => null)
            reachable = response.ok && body?.protocol === PROTOCOL_VERSION
          } catch { reachable = false }
        }
        sendJson(res, 200, {
          installed: true,
          running: true,
          self: { dns: info.self.dns, login: info.self.login, hostname: info.self.hostname },
          origin,
          peers: info.sameUser.length,
          reachable,
          installable: installSupported(),
          command,
          installUrl: 'https://tailscale.com/download',
        })
      } catch (error) {
        const message = String(error?.message ?? error)
        const attemptsText = (error?.attempts ?? []).join('\n')
        // The CLI reports a stopped backend on stderr, while `runStatus` wraps it
        // into a generic error. Detect the stopped state from either place.
        const stopped = /tailscale is stopped|not running|stopped/i.test(`${message}\n${attemptsText}`)
        sendJson(res, 200, {
          installed: tailscaleInstalled(),
          running: false,
          stopped,
          startable: process.platform === 'darwin' && tailscaleInstalled(),
          error: message,
          attempts: error?.attempts ?? [],
          diagnostics: {
            platform: process.platform,
            pid: process.pid,
            cwd: process.cwd(),
            candidates: tailscaleCandidates().map((candidate) => ({
              candidate,
              exists: candidate.includes('/') ? existsSync(candidate) : null,
            })),
          },
          installable: installSupported(),
          command,
          installUrl: 'https://tailscale.com/download',
        })
      }
      return
    }

    if (method === 'POST' && pathname === `${API_PREFIX}/tailscale/start`) {
      if (!local) return void unauthorized(res)
      if (process.platform !== 'darwin') {
        sendError(res, 400, 'bad-request', 'Starting Tailscale automatically is macOS-only; start it on this host.')
        return
      }
      const { execFile } = await import('node:child_process')
      const { promisify } = await import('node:util')
      try {
        await promisify(execFile)('open', ['-a', 'Tailscale'], { timeout: 10_000 })
        sendJson(res, 200, { ok: true })
      } catch (error) {
        sendJson(res, 200, { ok: false, stderr: String(error?.stderr ?? error?.message ?? error) })
      }
      return
    }

    if (method === 'POST' && pathname === `${API_PREFIX}/tailscale/serve`) {
      if (!local) return void unauthorized(res)
      const port = process.env.DSH_DEVICE_BRIDGE_PORT || req.socket?.localPort || 3080
      const { execFile } = await import('node:child_process')
      const { promisify } = await import('node:util')
      const { existsSync } = await import('node:fs')
      const binary = tailscaleCandidates().find((candidate) => candidate.includes('/') && existsSync(candidate))
        ?? tailscaleCandidates().at(-1)
      try {
        const result = await promisify(execFile)(binary, [
          'serve', '--bg', '--set-path', '/dsh-device-bridge', `http://127.0.0.1:${port}`,
        ], { timeout: 30_000, maxBuffer: 1024 * 1024, cwd: process.env.HOME })
        sendJson(res, 200, { ok: true, command: `${binary} serve --bg --set-path /dsh-device-bridge http://127.0.0.1:${port}`, stdout: result.stdout, stderr: result.stderr })
      } catch (error) {
        sendJson(res, 200, {
          ok: false,
          code: error?.code ?? null,
          stderr: String(error?.stderr ?? error?.message ?? error),
          command: `${binary} serve --bg --set-path /dsh-device-bridge http://127.0.0.1:${port}`,
        })
      }
      return
    }

    if (method === 'POST' && pathname === `${API_PREFIX}/tailscale/install`) {
      if (!local) return void unauthorized(res)
      if (!installSupported()) {
        sendError(res, 400, 'bad-request', 'Automatic install is macOS-only; run the printed command on this host.')
        return
      }
      const jobId = startInstall()
      sendJson(res, 202, { jobId })
      return
    }

    const installJobMatch = new RegExp(`^${API_PREFIX}/tailscale/install/([^/]+)$`).exec(pathname)
    if (method === 'GET' && installJobMatch) {
      if (!local) return void unauthorized(res)
      const job = getInstallJob(decodeURIComponent(installJobMatch[1]))
      if (!job) { sendError(res, 404, 'not-found', 'Unknown install job.'); return }
      sendJson(res, 200, job)
      return
    }

    if (method === 'GET' && pathname === `${API_PREFIX}/self`) {
      if (!local) return void unauthorized(res)
      const origin = `${req.socket?.encrypted ? 'https' : 'http'}://${req.headers.host ?? '127.0.0.1'}`
      sendJson(res, 200, {
        deviceId: state.deviceId,
        name: deviceName(config),
        origin,
        attachEnabled: state.attach?.enabled !== false,
        paired: Object.values(state.devices ?? {})
          .filter((device) => device.id !== state.deviceId)
          .map((device) => ({
          id: device.id, name: device.name, dns: device.dns ?? null,
          pairedAt: device.pairedAt ?? null, lastSeen: device.lastSeen ?? null,
        })),
        pairing: state.pairing && state.pairing.expiresAt > Date.now()
          ? { expiresAt: state.pairing.expiresAt }
          : null,
      })
      return
    }

    if (method === 'POST' && pathname === `${API_PREFIX}/attach`) {
      if (!local) return void unauthorized(res)
      const body = await readJson(req)
      updateState((next) => {
        next.attach = { enabled: body.enabled !== false }
        return next
      })
      sendJson(res, 200, { attachEnabled: body.enabled !== false })
      return
    }

    // Mint a pairing code on the device that is being attached to.
    if (method === 'POST' && pathname === `${API_PREFIX}/pair/code`) {
      if (!local) return void unauthorized(res)
      if (state.attach?.enabled === false) {
        sendError(res, 403, 'forbidden', 'Attach is disabled on this device.')
        return
      }
      const code = String(Math.floor(100000 + Math.random() * 900000))
      const expiresAt = Date.now() + PAIRING_TTL_MS
      updateState((next) => {
        next.pairing = { code, expiresAt }
        return next
      })
      sendJson(res, 200, { code, expiresAt })
      return
    }

    // A dials the other device: forward the pairing request and keep the token.
    if (method === 'POST' && pathname === `${API_PREFIX}/pair`) {
      if (!local) return void unauthorized(res)
      const body = await readJson(req)
      if (!body.address || !body.code) {
        sendError(res, 400, 'bad-request', 'address and code are required.')
        return
      }
      let target
      try {
        target = new URL(`${String(body.address).replace(/\/+$/, '')}${PATHS.pairRequest}`)
        if (target.protocol !== 'https:' && target.protocol !== 'http:') throw new Error('bad protocol')
      } catch {
        sendError(res, 400, 'bad-request', 'address must be an http(s) origin.')
        return
      }
      let response
      try {
        response = await fetch(target, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            code: String(body.code),
            deviceId: state.deviceId,
            name: deviceName(config),
            publicKey: state.publicKey,
          }),
          signal: AbortSignal.timeout(6_000),
        })
      } catch (error) {
        sendError(res, 502, 'offline', `cannot reach ${target.origin}: ${String(error?.message ?? error)}`)
        return
      }
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        sendError(res, response.status, payload?.error?.code ?? 'bad-request',
          payload?.error?.message ?? `HTTP ${response.status}`)
        return
      }
      updateState((next) => {
        next.devices = next.devices ?? {}
        next.devices[payload.device.id] = {
          id: payload.device.id,
          name: payload.device.name,
          dns: target.origin,
          token: payload.token,
          account: null,
          pairedAt: Date.now(),
          lastSeen: Date.now(),
        }
        return next
      })
      loadRemote().then((module) => module.premirrorDevice(ctx, id)).catch(() => {})
      sendJson(res, 200, { device: payload.device })
      return
    }

    if (method === 'POST' && pathname === PATHS.pairRequest) {
      const body = await readJson(req)
      if (body.auto === true) {
        if (state.attach?.enabled === false) {
          sendError(res, 403, 'forbidden', 'Attach is disabled on this device.')
          return
        }
        let mine = null
        try {
          const info = await tailscaleInfo()
          mine = accountHash(info.self.login)
        } catch { mine = null }
        if (!mine || body.accountHash !== mine) {
          sendError(res, 403, 'forbidden', 'The requesting device is not on the same account.')
          return
        }
        const token = randomBytes(32).toString('base64url')
        updateState((next) => {
          next.devices = next.devices ?? {}
          next.devices[body.deviceId] = {
            id: body.deviceId,
            name: body.name || body.deviceId,
            publicKey: body.publicKey,
            token,
            pairedAt: Date.now(),
            lastSeen: Date.now(),
          }
          return next
        })
        sendJson(res, 200, {
          ok: true,
          device: { id: state.deviceId, name: deviceName(config) },
          token,
        })
        return
      }
      const current = loadState().pairing
      if (!current || current.code !== body.code || current.expiresAt < Date.now()) {
        sendError(res, 403, 'bad-request', 'Pairing code is invalid or expired.')
        return
      }
      if (!body.deviceId || !body.publicKey) {
        sendError(res, 400, 'bad-request', 'deviceId and publicKey are required.')
        return
      }
      const token = randomBytes(32).toString('base64url')
      updateState((next) => {
        next.pairing = null
        next.devices = next.devices ?? {}
        next.devices[body.deviceId] = {
          id: body.deviceId,
          name: body.name || body.deviceId,
          publicKey: body.publicKey,
          token,
          pairedAt: Date.now(),
          lastSeen: Date.now(),
        }
        return next
      })
      sendJson(res, 200, {
        ok: true,
        device: { id: state.deviceId, name: deviceName(config) },
        token,
      })
      return
    }

    // Server-side probe: create a stub and stream without the browser, so a
    // failure is attributable to the host half alone.
    if (method === 'POST' && pathname === `${ROUTE_PREFIX}/probe/selftest`) {
      if (!local) return void unauthorized(res)
      const trace = []
      try {
        const mirror = await loadMirror()
        const created = await mirror.createStubSession(ctx, {})
        trace.push(['create', created.sessionId])
        const streamed = await mirror.streamDemo(ctx, created.sessionId)
        trace.push(['stream', streamed.frames])
      } catch (error) {
        trace.push(['error', String(error && error.stack ? error.stack : error)])
      }
      sendJson(res, 200, { trace })
      return
    }

    // M0 experiments (local only): mirror a session and publish a live stream.
    if (method === 'POST' && pathname === `${ROUTE_PREFIX}/probe/mirror`) {
      if (!local) return void unauthorized(res)
      const body = await readJson(req)
      const mirror = await loadMirror()
      const created = await mirror.createStubSession(ctx, body)
      sendJson(res, 200, created)
      return
    }

    const streamMatch = new RegExp(`^${ROUTE_PREFIX}/probe/mirror/([^/]+)/stream$`).exec(pathname)
    if (method === 'POST' && streamMatch) {
      if (!local) return void unauthorized(res)
      const mirror = await loadMirror()
      const result = await mirror.streamDemo(ctx, decodeURIComponent(streamMatch[1]))
      sendJson(res, 200, result)
      return
    }

    const logMatch = new RegExp(`^${ROUTE_PREFIX}/probe/mirror/([^/]+)/log$`).exec(pathname)
    if (method === 'GET' && logMatch) {
      if (!local) return void unauthorized(res)
      const remote = await loadRemote()
      sendJson(res, 200, await remote.mirrorLog(ctx, decodeURIComponent(logMatch[1])))
      return
    }

    const fetchMatch = new RegExp(`^${ROUTE_PREFIX}/probe/mirror/([^/]+)/fetch$`).exec(pathname)
    if (method === 'POST' && fetchMatch) {
      if (!local) return void unauthorized(res)
      const body = await readJson(req)
      const remote = await loadRemote()
      sendJson(res, 200, await remote.downloadForMirror(decodeURIComponent(fetchMatch[1]), String(body.path ?? '')))
      return
    }

    const sayMatch = new RegExp(`^${ROUTE_PREFIX}/probe/mirror/([^/]+)/say$`).exec(pathname)
    if (method === 'POST' && sayMatch) {
      if (!local) return void unauthorized(res)
      const body = await readJson(req)
      const mirror = await loadMirror()
      await mirror.sayToStub(ctx, decodeURIComponent(sayMatch[1]), String(body.text ?? ''))
      sendJson(res, 200, { ok: true })
      return
    }

    const stateMatch = new RegExp(`^${ROUTE_PREFIX}/probe/mirror/([^/]+)/state$`).exec(pathname)
    if (method === 'GET' && stateMatch) {
      if (!local) return void unauthorized(res)
      const id = decodeURIComponent(stateMatch[1])
      const mirror = await loadMirror()
      const snapshot = await ctx.sessionPersistence.stat(id)
      sendJson(res, 200, { id, events: snapshot?.eventCount ?? null, stats: mirror.stubStats(id) })
      return
    }

    const disposeMatch = new RegExp(`^${ROUTE_PREFIX}/probe/mirror/([^/]+)$`).exec(pathname)
    if (method === 'DELETE' && disposeMatch) {
      if (!local) return void unauthorized(res)
      const mirror = await loadMirror()
      mirror.disposeStub(decodeURIComponent(disposeMatch[1]))
      sendJson(res, 200, { ok: true })
      return
    }

    if (method === 'GET' && pathname === PATHS.probe) {
      if (!local) return void unauthorized(res)
      let tailscale = null
      try {
        const info = await tailscaleInfo({ force: true })
        tailscale = { bin: info.bin, self: info.self, peers: info.sameUser.length }
      } catch (error) {
        tailscale = { error: String(error?.message ?? error) }
      }
      sendJson(res, 200, {
        protocol: PROTOCOL_VERSION,
        pluginVersion: PLUGIN_VERSION,
        deviceId: state.deviceId,
        statePath: statePath(),
        tailscale,
      })
      return
    }

    // M1a: stored sessions of this device, and mirroring a peer's session.
    if (method === 'GET' && pathname === `${API_PREFIX}/remote/sessions`) {
      const remote = await loadRemote()
      const cwd = requestPath(req).searchParams.get('cwd')
      sendJson(res, 200, { sessions: await remote.listStoredSessions(ctx, { cwd }) })
      return
    }

    if (method === 'POST' && pathname === `${API_PREFIX}/remote/sessions`) {
      const body = await readJson(req)
      if (!body.cwd) { sendError(res, 400, 'bad-request', 'cwd is required.'); return }
      const remote = await loadRemote()
      sendJson(res, 200, await remote.createStoredSession(ctx, String(body.cwd)))
      return
    }

    if (method === 'GET' && pathname === `${API_PREFIX}/remote/workspaces`) {
      const remote = await loadRemote()
      sendJson(res, 200, { workspaces: await remote.listStoredWorkspaces(ctx) })
      return
    }

    const historyMatch = new RegExp(`^${API_PREFIX}/remote/sessions/([^/]+)/history$`).exec(pathname)
    if (method === 'GET' && historyMatch) {
      const remote = await loadRemote()
      sendJson(res, 200, await remote.readStoredHistory(ctx, decodeURIComponent(historyMatch[1])))
      return
    }

    const peerSessionsMatch = new RegExp(`^${API_PREFIX}/remote/devices/([^/]+)/sessions$`).exec(pathname)
    if (method === 'GET' && peerSessionsMatch) {
      if (!local) return void unauthorized(res)
      const remote = await loadRemote()
      const cwd = requestPath(req).searchParams.get('cwd')
      sendJson(res, 200, await remote.listDeviceSessions(decodeURIComponent(peerSessionsMatch[1]), cwd))
      return
    }

    const peerWorkspacesMatch = new RegExp(`^${API_PREFIX}/remote/devices/([^/]+)/workspaces$`).exec(pathname)
    if (method === 'GET' && peerWorkspacesMatch) {
      if (!local) return void unauthorized(res)
      const remote = await loadRemote()
      sendJson(res, 200, await remote.listDeviceWorkspaces(decodeURIComponent(peerWorkspacesMatch[1])))
      return
    }

    const remoteStreamMatch = new RegExp(`^${API_PREFIX}/remote/sessions/([^/]+)/stream$`).exec(pathname)
    if (method === 'GET' && remoteStreamMatch) {
      const id = decodeURIComponent(remoteStreamMatch[1])
      const remote = await loadRemote()
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      const send = (payload) => { try { res.write(`data: ${JSON.stringify(payload)}\n\n`) } catch {} }
      remote.addWatcher(id, send)
      remote.ensureApprovalBridge(ctx)
      send({ kind: 'ready' })
      const offEvent = ctx.on('session/event', (session, event) => {
        if (session.id !== id) return
        const input = remote.normalizeEvent(event)
        if (input) send({ kind: 'event', seq: event.seq, input })
      })
      const offFrame = ctx.on('agent/assistant-stream', ({ agent, frame }) => {
        if (agent.session.id === id) send({ kind: 'frame', frame })
      }, { global: true })
      const keepAlive = setInterval(() => send({ kind: 'ping' }), 15_000)
      req.on('close', () => {
        remote.removeWatcher(id, send)
        clearInterval(keepAlive)
        offEvent?.()
        offFrame?.()
        try { res.end() } catch {}
      })
      return
    }

    if (method === 'GET' && pathname === `${API_PREFIX}/remote/mirrors`) {
      if (!local) return void unauthorized(res)
      const remote = await loadRemote()
      sendJson(res, 200, { mirrors: remote.listMirrorStatus() })
      return
    }

    const approvalAnswerMatch = new RegExp(`^${API_PREFIX}/remote/approvals/([^/]+)$`).exec(pathname)
    if (method === 'POST' && approvalAnswerMatch) {
      const body = await readJson(req)
      const remote = await loadRemote()
      const ok = remote.resolveApproval(decodeURIComponent(approvalAnswerMatch[1]), String(body.decision ?? 'cancelled'))
      if (!ok) { sendError(res, 404, 'not-found', 'Unknown or expired approval.'); return }
      sendJson(res, 200, { ok: true })
      return
    }

    const remoteFileMatch = new RegExp(`^${API_PREFIX}/remote/sessions/([^/]+)/file$`).exec(pathname)
    if (method === 'GET' && remoteFileMatch) {
      const remote = await loadRemote()
      const file = await remote.readSessionFile(ctx, decodeURIComponent(remoteFileMatch[1]), requestPath(req).searchParams.get('path'))
      res.writeHead(200, {
        'content-type': file.contentType,
        'content-length': file.bytes.length,
        'cache-control': 'no-store',
      })
      res.end(file.bytes)
      return
    }

    const deviceFileMatch = new RegExp(`^${API_PREFIX}/remote/devices/([^/]+)/file$`).exec(pathname)
    if (method === 'GET' && deviceFileMatch) {
      if (!local) return void unauthorized(res)
      const params = requestPath(req).searchParams
      const remote = await loadRemote()
      const file = await remote.fetchDeviceFile(
        decodeURIComponent(deviceFileMatch[1]),
        params.get('session') ?? '',
        params.get('path') ?? '',
      )
      res.writeHead(200, { 'content-type': file.contentType, 'content-length': file.bytes.length, 'cache-control': 'no-store' })
      res.end(file.bytes)
      return
    }

    const promptMatch = new RegExp(`^${API_PREFIX}/remote/sessions/([^/]+)/prompt$`).exec(pathname)
    if (method === 'POST' && promptMatch) {
      const body = await readJson(req)
      if (!body.text || !String(body.text).trim()) {
        sendError(res, 400, 'bad-request', 'text is required.')
        return
      }
      const remote = await loadRemote()
      sendJson(res, 200, await remote.promptLocal(ctx, decodeURIComponent(promptMatch[1]), String(body.text), body.mode))
      return
    }

    const cancelMatch = new RegExp(`^${API_PREFIX}/remote/sessions/([^/]+)/cancel$`).exec(pathname)
    if (method === 'POST' && cancelMatch) {
      const remote = await loadRemote()
      sendJson(res, 200, await remote.cancelLocal(ctx, decodeURIComponent(cancelMatch[1])))
      return
    }

    const premirrorMatch = new RegExp(`^${API_PREFIX}/remote/devices/([^/]+)/premirror$`).exec(pathname)
    if (method === 'POST' && premirrorMatch) {
      if (!local) return void unauthorized(res)
      const remote = await loadRemote()
      const body = await readJson(req).catch(() => ({}))
      sendJson(res, 200, await remote.premirrorDevice(ctx, decodeURIComponent(premirrorMatch[1]), { force: body.force === true }))
      return
    }

    const attachMatch = new RegExp(`^${API_PREFIX}/devices/([^/]+)/attach$`).exec(pathname)
    if (method === 'POST' && attachMatch) {
      if (!local) return void unauthorized(res)
      const id = decodeURIComponent(attachMatch[1])
      const device = state.devices?.[id]
      if (!device?.dns) { sendError(res, 404, 'not-found', 'Unknown device.'); return }
      const raw = String(device.dns)
      const origin = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
      let accountHashValue = null
      try {
        const info = await tailscaleInfo()
        accountHashValue = accountHash(info.self.login)
      } catch { accountHashValue = null }
      let response
      try {
        response = await fetch(`${origin.replace(/\/+$/, '')}${PATHS.pairRequest}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            auto: true,
            deviceId: state.deviceId,
            name: deviceName(config),
            publicKey: state.publicKey,
            accountHash: accountHashValue,
          }),
          signal: AbortSignal.timeout(8_000),
        })
      } catch (error) {
        sendError(res, 502, 'offline', `cannot reach ${device.name || id}: ${String(error?.message ?? error)}`)
        return
      }
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        sendError(res, response.status, payload?.error?.code ?? 'bad-request', payload?.error?.message ?? `HTTP ${response.status}`)
        return
      }
      updateState((next) => {
        next.devices = next.devices ?? {}
        next.devices[id] = {
          ...(next.devices[id] ?? {}),
          id,
          name: next.devices[id]?.name ?? device.name,
          dns: origin,
          token: payload.token,
          pairedAt: Date.now(),
          lastSeen: Date.now(),
        }
        return next
      })
      loadRemote().then((module) => module.premirrorDevice(ctx, id)).catch(() => {})
      sendJson(res, 200, { device: payload.device })
      return
    }

    const mirrorMatch = new RegExp(`^${API_PREFIX}/remote/devices/([^/]+)/mirror$`).exec(pathname)
    if (method === 'POST' && mirrorMatch) {
      if (!local) return void unauthorized(res)
      const body = await readJson(req)
      if (!body.sessionId && !body.create) { sendError(res, 400, 'bad-request', 'sessionId or cwd is required.'); return }
      const remote = await loadRemote()
      sendJson(res, 200, await remote.createMirror(
        ctx,
        decodeURIComponent(mirrorMatch[1]),
        body.sessionId ? String(body.sessionId) : '',
        { create: body.create === true, cwd: body.cwd ? String(body.cwd) : null },
      ))
      return
    }

    sendError(res, 404, 'not-found', `No route for ${method} ${pathname}`)
  } catch (error) {
    sendError(res, error?.status ?? 500, error?.code ?? 'bad-request', String(error?.message ?? error))
  }
}
