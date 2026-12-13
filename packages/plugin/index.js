import { apply as applyBridge } from './src/host/index.js'

/**
 * Host half of dsh-device-bridge.
 *
 * Registers `/dsh-device-bridge` for peer discovery and the session bridge, and
 * embeds the WeChat channel host so a single bundle provides both. The WeChat
 * host is optional at runtime: if it cannot start (for example a standalone
 * dsh-wechat-channel already owns its lock), the device bridge keeps working.
 */
export const name = 'dsh-device-bridge'

// Kept in step with `vendor/wechat/index.js` (checked by scripts/check.mjs).
// The module itself is imported lazily so a missing optional dependency cannot
// stop the device bridge from loading.
const WECHAT_INJECT = [
  'agents',
  'sessions',
  'sessionQuery',
  'sessionController',
  'workspaceRegistry',
  'sessionTitle',
  'typertGateway',
  'attachments',
  'webServer',
  'connection',
  'tools',
]

export const inject = [
  ...new Set([
    'webServer',
    'sessions',
    'sessionPersistence',
    'agents',
    ...WECHAT_INJECT,
  ]),
]

export function apply(ctx, config) {
  applyBridge(ctx, config)
  if (config?.wechat === false) return
  // A standalone dsh-wechat-channel may already own the host lock/route, or an
  // optional dependency may be missing. Losing WeChat must not take the device
  // bridge down with it.
  void import('./vendor/wechat/index.js')
    .then(({ apply: applyWechat }) => {
      applyWechat(ctx, {
        ...(config?.wechatDataDir ? { dataDir: String(config.wechatDataDir) } : {}),
        autoStart: config?.wechatAutoStart !== false,
      })
    })
    .catch((error) => {
      console.warn(`[dsh-device-bridge] embedded WeChat channel unavailable: ${String(error?.message ?? error)}`)
    })
}
