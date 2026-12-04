import { ROUTE_PREFIX } from '../protocol.js'
import { startBridge } from './bridge.js'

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
  void startBridge(ctx, config ?? {})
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
