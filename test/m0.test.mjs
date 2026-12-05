import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'ddb-test-'))
process.env.DSH_DEVICE_BRIDGE_AUTO_SERVE = '0'

const plugin = await import('../packages/plugin/index.js')

function fakeContext() {
  const routes = []
  return {
    routes,
    ctx: {
      webServer: { register: (route) => { routes.push(route); return () => {} } },
      effect: (factory) => factory(),
    },
  }
}

async function withServer(handler, run) {
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    return await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('registers one prefix route and injects webServer', () => {
  assert.ok(plugin.inject.includes('webServer'))
  const { ctx, routes } = fakeContext()
  plugin.apply(ctx, {})
  assert.equal(routes.length, 1)
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(routes[0].path, '/dsh-device-bridge')
})

test('handshake reports the protocol and a stable device id', async () => {
  const { ctx, routes } = fakeContext()
  plugin.apply(ctx, { deviceName: 'test-mac' })
  await withServer((req, res) => routes[0].handler(req, res), async (base) => {
    const first = await (await fetch(`${base}/dsh-device-bridge/v1/handshake`)).json()
    const second = await (await fetch(`${base}/dsh-device-bridge/v1/handshake`)).json()
    assert.equal(first.protocol, 1)
    assert.equal(first.pluginVersion, '0.1.0-m0')
    assert.equal(first.name, 'test-mac')
    assert.equal(first.deviceId, second.deviceId)
    assert.ok(first.capabilities.includes('handshake'))
  })
})

test('devices lists the current device and reports a discovery error without Tailscale', async () => {
  const { ctx, routes } = fakeContext()
  plugin.apply(ctx, { deviceName: 'test-mac' })
  await withServer((req, res) => routes[0].handler(req, res), async (base) => {
    const response = await fetch(`${base}/dsh-device-bridge/v1/devices`)
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.discovery.provider, 'tailscale')
    assert.equal(body.discovery.provider, 'tailscale')
    assert.ok(body.discovery.error === null || ['tailscale-not-installed', 'tailscale-unavailable'].includes(body.discovery.error))
    assert.ok(body.devices.length >= 1)
    assert.ok(body.devices.some((device) => device.current === true))
  })
})

test('unknown route answers 404', async () => {
  const { ctx, routes } = fakeContext()
  plugin.apply(ctx, {})
  await withServer((req, res) => routes[0].handler(req, res), async (base) => {
    const response = await fetch(`${base}/dsh-device-bridge/v1/nope`)
    assert.equal(response.status, 404)
    const body = await response.json()
    assert.equal(body.error.code, 'not-found')
  })
})

test('pairing: mint a code, accept a peer, and show it as paired', async () => {
  const { ctx, routes } = fakeContext()
  plugin.apply(ctx, { deviceName: 'test-mac' })
  await withServer((req, res) => routes[0].handler(req, res), async (base) => {
    const minted = await (await fetch(`${base}/dsh-device-bridge/v1/pair/code`, { method: 'POST' })).json()
    assert.match(minted.code, /^\d{6}$/)
    const accepted = await (await fetch(`${base}/dsh-device-bridge/v1/pair/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: minted.code, deviceId: 'peer-1', name: 'peer', publicKey: 'pk' }),
    })).json()
    assert.equal(accepted.ok, true)
    assert.ok(accepted.token.length > 20)
    assert.equal(accepted.device.name, 'test-mac')
    const devices = await (await fetch(`${base}/dsh-device-bridge/v1/devices`)).json()
    const peer = devices.devices.find((device) => device.id === 'peer-1')
    assert.equal(peer.paired, true)
    assert.equal(peer.token, undefined, 'tokens must never leave the host')
  })
})

test('attach switch off rejects pairing codes', async () => {
  const { ctx, routes } = fakeContext()
  plugin.apply(ctx, { deviceName: 'test-mac' })
  await withServer((req, res) => routes[0].handler(req, res), async (base) => {
    await fetch(`${base}/dsh-device-bridge/v1/attach`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    })
    const response = await fetch(`${base}/dsh-device-bridge/v1/pair/code`, { method: 'POST' })
    assert.equal(response.status, 403)
    await fetch(`${base}/dsh-device-bridge/v1/attach`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    })
  })
})

test('tailscale status reports state and the serve command', async () => {
  const { ctx, routes } = fakeContext()
  plugin.apply(ctx, { deviceName: 'test-mac' })
  await withServer((req, res) => routes[0].handler(req, res), async (base) => {
    const status = await (await fetch(`${base}/dsh-device-bridge/v1/tailscale`)).json()
    assert.equal(typeof status.installed, 'boolean')
    assert.match(status.command, /serve --bg --set-path \/dsh-device-bridge http:\/\/127\.0\.0\.1:\d+$/)
    assert.ok(status.installUrl.startsWith('https://'))
    if (status.installed) assert.ok(status.self?.dns)
  })
})
