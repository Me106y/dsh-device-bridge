import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { ROUTE_PREFIX } from '../protocol.js'
import { startBridge } from './bridge.js'
import { tailscaleCandidates } from './discovery.js'

/**
 * Keep the tailnet mapping pointed at this process's bridge port. The bridge
 * port is stable (41309) but can fall back when taken, and a user may have
 * moved it; reconciling on boot removes a manual step after every restart.
 */
async function reconcileServe(port) {
  if (process.env.DSH_DEVICE_BRIDGE_AUTO_SERVE === '0') return
  // Never touch the operator's tailnet from a test run.
  if (process.env.NODE_TEST_CONTEXT) return
  const bin = tailscaleCandidates().find((candidate) => candidate.includes('/') && existsSync(candidate))
  if (!bin) return
  const run = (args) => promisify(execFile)(bin, args, {
    timeout: 20_000,
    env: { ...process.env, TERM: process.env.TERM || 'dumb' },
  })
  try {
    const { stdout } = await run(['serve', 'status'])
    if (stdout.includes(`127.0.0.1:${port}`)) return
    await run(['serve', '--bg', '--set-path', '/dsh-device-bridge', `http://127.0.0.1:${port}`])
  } catch {
    // Tailscale may be absent or logged out; the status card reports that.
  }
}

export const name = 'dsh-device-bridge'

/** Cache one dispatch module generation briefly; edits go live within ~0.5s. */
let cached = { at: 0, module: null }

async function loadDispatch() {
  if (cached.module && Date.now() - cached.at < 500) return cached.module
  const url = new URL('./dispatch.js', import.meta.url)
  url.searchParams.set('t', String(Date.now()))
  const module = await import(url.href)
  cached = { at: Date.now(), module }
  return module
}

export function apply(ctx, config) {
  const prefix = String(config?.routePrefix || ROUTE_PREFIX)
  // Remote surface for `tailscale serve`: bare /v1 paths, its own port.
  void startBridge(ctx, config ?? {}).then((port) => reconcileServe(port)).catch(() => {})
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: prefix,
    handler: async (req, res) => {
      try {
        const module = await loadDispatch()
        await module.dispatch(req, res, config ?? {}, ctx)
      } catch (error) {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
        }
        res.end(JSON.stringify({ error: { code: 'bad-request', message: String(error?.stack ?? error) } }))
      }
    },
  }), 'dsh-device-bridge: routes')
}
