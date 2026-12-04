import { isIP } from 'node:net'
import { apiError } from '../protocol.js'

export function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

export function sendError(res, status, code, message) {
  sendJson(res, status, apiError(code, message))
}

export async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 256 * 1024) throw new Error('body too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function requestPath(req) {
  const url = new URL(req.url ?? '/', 'http://device-bridge.invalid')
  return { pathname: url.pathname, searchParams: url.searchParams }
}

export function isLoopback(req) {
  // The bridge listener marks requests it accepts from the tailnet.
  if (req.__dshDeviceBridgeRemote) return false
  const address = req.socket?.remoteAddress ?? ''
  const bare = address.startsWith('::ffff:') ? address.slice(7) : address
  if (bare === '::1' || bare === '127.0.0.1') return true
  return isIP(bare) === 4 && bare.startsWith('127.')
}

export function bearer(req) {
  const header = req.headers.authorization ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match ? match[1] : null
}

/** Constant-time-ish comparison for M0; replace with a real verifier in M1. */
export function tokenMatches(expected, provided) {
  if (!expected || !provided || expected.length !== provided.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i)
  return diff === 0
}
