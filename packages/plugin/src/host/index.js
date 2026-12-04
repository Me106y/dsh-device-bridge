import { createHash, randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import {
  API_PREFIX,
  PATHS,
  PLUGIN_VERSION,
  PROTOCOL_VERSION,
  ROUTE_PREFIX,
} from '../protocol.js'
import { discoverDevices, tailscaleInfo } from './discovery.js'
import { isLoopback, readJson, requestPath, sendError, sendJson } from './http.js'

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
    capabilities: CAPABILITIES,
  }
}

function mergeDevices(state, discovered, config) {
  const byId = new Map()
  for (const device of Object.values(state.devices ?? {})) {
    byId.set(device.id, { ...device, online: false })
  }
  const now = Date.now()
  for (const device of discovered) {
    byId.set(device.id, { ...byId.get(device.id), ...device, online: true, lastSeen: now })
  }
  if (discovered.length > 0) {
    updateState((next) => {
      next.devices = next.devices ?? {}
      for (const device of discovered) {
        next.devices[device.id] = {
          id: device.id,
          name: device.name,
          account: device.account,
          dns: device.dns,
          pluginVersion: device.pluginVersion,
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

async function dispatch(req, res, config, ctx) {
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
      sendJson(res, 200, {
        devices: mergeDevices(state, discovered, config),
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

    // M1 pairing endpoints: the code is minted locally on the device that is
    // being attached to, and consumed by a remote pairing request.
    if (method === 'GET' && pathname === `${API_PREFIX}/pair/code`) {
      if (!local) return void unauthorized(res)
      const code = String(Math.floor(100000 + Math.random() * 900000))
      const expiresAt = Date.now() + 60_000
      updateState((next) => {
        next.pairing = { code, expiresAt }
        return next
      })
      sendJson(res, 200, { code, expiresAt })
      return
    }

    if (method === 'POST' && pathname === PATHS.pairRequest) {
      const body = await readJson(req)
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
      sendJson(res, 200, { ok: true, deviceId: body.deviceId, token })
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

    sendError(res, 404, 'not-found', `No route for ${method} ${pathname}`)
  } catch (error) {
    sendError(res, 500, 'bad-request', String(error?.message ?? error))
  }
}

export function apply(ctx, config) {
  const prefix = String(config?.routePrefix || ROUTE_PREFIX)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: prefix,
    handler: (req, res) => dispatch(req, res, config ?? {}, ctx),
  }), 'dsh-device-bridge: routes')
}
