import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'ddb-test-'))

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
  assert.deepEqual(plugin.inject, ['webServer'])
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
    assert.ok(['tailscale-not-installed', 'tailscale-unavailable'].includes(body.discovery.error))
    assert.equal(body.devices.length, 1)
    assert.equal(body.devices[0].current, true)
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
