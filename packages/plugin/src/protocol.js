/**
 * Shared wire vocabulary for dsh-device-bridge.
 *
 * The Host half imports this module directly. The browser half cannot import
 * files (the Client module table only exposes platform modules), so it repeats
 * the few constants it needs; `scripts/check.mjs` asserts the two copies agree.
 */

export const PROTOCOL_VERSION = 1
export const PLUGIN_VERSION = '0.1.0-m0'

/** Reserved route prefix. Only this prefix is exposed through `tailscale serve`. */
export const ROUTE_PREFIX = '/dsh-device-bridge'
export const API_PREFIX = `${ROUTE_PREFIX}/v1`

export const PATHS = Object.freeze({
  handshake: `${API_PREFIX}/handshake`,
  pairRequest: `${API_PREFIX}/pair/request`,
  devices: `${API_PREFIX}/devices`,
  revoke: (id) => `${API_PREFIX}/devices/${encodeURIComponent(id)}/revoke`,
  workspaces: `${API_PREFIX}/workspaces`,
  sessions: `${API_PREFIX}/sessions`,
  history: (id, cursor) =>
    `${API_PREFIX}/sessions/${encodeURIComponent(id)}/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  stream: (id) => `${API_PREFIX}/sessions/${encodeURIComponent(id)}/stream`,
  prompt: (id) => `${API_PREFIX}/sessions/${encodeURIComponent(id)}/prompt`,
  stop: (id) => `${API_PREFIX}/sessions/${encodeURIComponent(id)}/stop`,
  approval: (id) => `${API_PREFIX}/sessions/${encodeURIComponent(id)}/approval`,
  question: (id) => `${API_PREFIX}/sessions/${encodeURIComponent(id)}/question`,
  files: `${API_PREFIX}/files`,
  probe: `${ROUTE_PREFIX}/probe`,
})

export const ERROR_CODES = Object.freeze({
  unauthorized: 'unauthorized',
  forbidden: 'forbidden',
  versionMismatch: 'version-mismatch',
  deviceRevoked: 'device-revoked',
  sessionGone: 'session-gone',
  offline: 'offline',
  pathDenied: 'path-denied',
  notFound: 'not-found',
  badRequest: 'bad-request',
})

/** Pairing codes are short-lived and single-use. */
export const PAIRING_TTL_MS = 60_000
export const PROBE_TIMEOUT_MS = 1_500
export const HEARTBEAT_INTERVAL_MS = 15_000

/** Cache budget for one mirrored session on the controlling device. */
export const CACHE_MAX_EVENTS = 200
export const CACHE_MAX_BYTES = 2 * 1024 * 1024

export function apiError(code, message) {
  return { error: { code, message } }
}
