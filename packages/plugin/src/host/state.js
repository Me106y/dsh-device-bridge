import { randomUUID, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * M0 keeps plugin state in one JSON file. Tokens move to the Harness credential
 * service in M1; until then the file is chmod 0600 and never leaves the device.
 */
const HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const STATE_PATH = join(HOME, 'device-bridge', 'state.json')

function identity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return {
    deviceId: randomUUID(),
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  }
}

function emptyState() {
  return {
    version: 1,
    ...identity(),
    devices: {},
    pairing: null,
    attach: { enabled: true },
    tailscale: { serveConfigured: false },
  }
}

let cached = null

export function loadState() {
  if (cached) return cached
  try {
    const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf8'))
    cached = parsed && parsed.deviceId && parsed.privateKey ? parsed : { ...emptyState(), ...parsed }
  } catch {
    cached = null
  }
  if (!cached || !cached.deviceId || !cached.privateKey) {
    cached = emptyState()
    saveState()
  }
  return cached
}

export function saveState() {
  if (!cached) return
  mkdirSync(dirname(STATE_PATH), { recursive: true, mode: 0o700 })
  writeFileSync(STATE_PATH, JSON.stringify(cached, null, 2), { mode: 0o600 })
}

export function updateState(mutate) {
  const state = loadState()
  const next = mutate(structuredClone(state))
  cached = { ...state, ...next }
  saveState()
  return cached
}

export function statePath() {
  return STATE_PATH
}
