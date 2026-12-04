import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import { PATHS, PROBE_TIMEOUT_MS, PLUGIN_VERSION, PROTOCOL_VERSION } from '../protocol.js'

const execFileAsync = promisify(execFile)

const BINARIES = [
  process.env.DSH_DEVICE_BRIDGE_TAILSCALE,
  'tailscale',
  '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
  '/usr/local/bin/tailscale',
  '/opt/homebrew/bin/tailscale',
].filter(Boolean)

const CACHE_MS = 10_000
let cache = { at: 0, value: null }

export function tailscaleCandidates() {
  return [...BINARIES]
}

/** Absolute candidates that exist right now; used for the installed check. */
export function tailscaleInstalled() {
  return BINARIES.some((candidate) => candidate.includes('/') && existsSync(candidate))
}

async function runStatus() {
  const attempts = []
  for (const bin of BINARIES) {
    try {
      const { stdout } = await execFileAsync(bin, ['status', '--json'], {
        timeout: 4_000,
        maxBuffer: 8 * 1024 * 1024,
        cwd: homedir(),
        env: { ...process.env, TERM: process.env.TERM || 'dumb' },
      })
      return { bin, status: JSON.parse(stdout) }
    } catch (error) {
      const code = error?.code ?? 'unknown'
      const detail = String(error?.stderr ?? error?.message ?? '').trim().slice(0, 120)
      attempts.push(`${bin} -> ${code}${detail ? ` (${detail})` : ''}`)
    }
  }
  const reason = tailscaleInstalled() ? 'tailscale-unavailable' : 'tailscale-not-installed'
  const error = new Error(reason)
  error.attempts = attempts
  throw error
}

function selfInfo(status) {
  const self = status.Self ?? {}
  const userId = self.UserID
  const user = userId != null ? status.User?.[String(userId)] : undefined
  return {
    userId,
    login: user?.LoginName ?? null,
    dns: String(self.DNSName ?? '').replace(/\.$/, ''),
    hostname: self.HostName ?? null,
  }
}

/** Local tailnet view: this node plus online peers owned by the same tailnet user. */
export async function tailscaleInfo({ force = false } = {}) {
  const now = Date.now()
  if (!force && cache.value && now - cache.at < CACHE_MS) return cache.value
  const { bin, status } = await runStatus()
  const self = selfInfo(status)
  const peers = Object.values(status.Peer ?? {})
    .filter((peer) => peer && peer.Online !== false)
    .map((peer) => ({
      id: peer.ID,
      hostname: peer.HostName ?? null,
      dns: String(peer.DNSName ?? '').replace(/\.$/, ''),
      ips: peer.TailscaleIPs ?? [],
      userId: peer.UserID ?? null,
      os: peer.OS ?? null,
      online: peer.Online !== false,
    }))
  const value = { bin, self, peers, sameUser: peers.filter((p) => self.userId == null || p.userId === self.userId) }
  cache = { at: now, value }
  return value
}

async function probe(peer) {
  if (!peer.dns) return null
  try {
    const response = await fetch(`https://${peer.dns}${PATHS.handshake}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const body = await response.json()
    if (body?.protocol !== PROTOCOL_VERSION) return null
    return { ...body, dns: peer.dns }
  } catch {
    return null
  }
}

/** Probe same-user peers; returns the ones that answer with a compatible handshake. */
export async function discoverDevices() {
  const info = await tailscaleInfo()
  const results = await Promise.all(info.sameUser.map(probe))
  return results.filter(Boolean).map((handshake) => ({
    id: handshake.deviceId,
    name: handshake.name || handshake.deviceId,
    account: handshake.account ?? null,
    pluginVersion: handshake.pluginVersion || PLUGIN_VERSION,
    protocol: handshake.protocol,
    online: true,
    dns: handshake.dns,
  }))
}

export function resetDiscoveryCache() {
  cache = { at: 0, value: null }
}
