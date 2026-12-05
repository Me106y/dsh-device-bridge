import { createServer } from 'node:http'
import { ROUTE_PREFIX } from '../protocol.js'
import { loadState } from './state.js'

/**
 * Dedicated loopback listener for the tailnet surface.
 *
 * `tailscale serve --set-path /dsh-device-bridge` strips the mount prefix, so
 * this server receives bare `/v1/...` paths and rewrites them back. It exposes
 * only this plugin's endpoints (never the DSH UI) and never trusts the socket
 * address: anything arriving here is remote, and only the handshake and a
 * code-gated pairing request are anonymous. Everything else needs a paired
 * device's bearer token.
 */

let cached = { at: 0, module: null }

async function loadDispatch() {
  if (cached.module && Date.now() - cached.at < 500) return cached.module
  const url = new URL('./dispatch.js', import.meta.url)
  url.searchParams.set('t', String(Date.now()))
  const module = await import(url.href)
  cached = { at: Date.now(), module }
  return module
}

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload) })
  res.end(payload)
}

function isAnonymous(pathname) {
  return pathname === `${ROUTE_PREFIX}/v1/handshake`
    || pathname === `${ROUTE_PREFIX}/v1/pair/request`
}

function tokenMatches(state, header) {
  const match = /^Bearer\s+(.+)$/i.exec(header ?? '')
  if (!match) return false
  const provided = match[1]
  for (const device of Object.values(state.devices ?? {})) {
    const expected = device.token
    if (!expected || expected.length !== provided.length) continue
    let diff = 0
    for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i)
    if (diff === 0) return true
  }
  return false
}

export function startBridge(ctx, config) {
  const server = createServer(async (req, res) => {
    const original = req.url ?? '/'
    const pathname = new URL(original, 'http://bridge.invalid').pathname
    if (!pathname.startsWith(ROUTE_PREFIX)) {
      req.url = `${ROUTE_PREFIX}${original.startsWith('/') ? '' : '/'}${original}`
    }
    const rewritten = new URL(req.url, 'http://bridge.invalid').pathname
    if (!isAnonymous(rewritten) && !tokenMatches(loadState(), req.headers.authorization)) {
      json(res, 401, { error: { code: 'unauthorized', message: 'A paired device token is required.' } })
      return
    }
    // Requests here are remote even though the socket is loopback.
    req.__dshDeviceBridgeRemote = true
    try {
      const module = await loadDispatch()
      await module.dispatch(req, res, config ?? {}, ctx, { remote: true })
    } catch (error) {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: { code: 'bad-request', message: String(error?.stack ?? error) } }))
    }
  })

  // The app already owns the loop; an unref'd listener never keeps a process
  // (or a test run) alive on its own.
  server.unref()

  // Prefer a stable port so an existing `tailscale serve` target stays valid
  // across restarts; fall back to an ephemeral port when it is taken.
  const preferred = Number(config?.bridgePort) || 41309
  const listen = (port) => new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      const { port: bound } = server.address()
      process.env.DSH_DEVICE_BRIDGE_PORT = String(bound)
      resolve(bound)
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, '127.0.0.1')
  })
  const listening = listen(preferred).catch(() => listen(0))

  ctx.effect(() => () => {
    delete process.env.DSH_DEVICE_BRIDGE_PORT
    server.close()
  }, 'dsh-device-bridge: bridge listener')

  return listening
}
