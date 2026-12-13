import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'ddb-wechat-'))
process.env.DSH_DEVICE_BRIDGE_AUTO_SERVE = '0'
process.env.NODE_TEST_CONTEXT = '1'

const routes = []
const disposers = []
const tools = []

const ctx = {
  webServer: {
    host: '127.0.0.1',
    register(route) {
      routes.push(route)
      return () => {}
    },
  },
  effect(factory) {
    const dispose = factory()
    if (typeof dispose === 'function') disposers.push(dispose)
    return () => {}
  },
  on() {
    return () => {}
  },
  get(name) {
    if (name === 'sessionController') return { resolveAgent() {}, create() {}, prompt() {}, cancel() {} }
    if (name === 'workspaceRegistry') return { create() {} }
    return undefined
  },
  agents: { get() {} },
  sessionController: { resolveAgent() {}, create() {}, prompt() {}, cancel() {} },
  sessions: { flush() {}, prepare() {}, enter() {}, announce() {} },
  sessionPersistence: { create() {}, stat() {}, list() {}, open() {} },
  sessionQuery: { listSessions() {} },
  typertGateway: { wireStream: {} },
  attachments: { saveImages() {}, saveFileStream() {} },
  connection: { createSharedFetchHandler() {} },
  tools: {
    register(tool) {
      tools.push(tool)
      return () => {}
    },
  },
  workspaceRegistry: { create() {} },
  sessionTitle: {},
}

const plugin = await import('../packages/plugin/index.js')
plugin.apply(ctx, {})
await new Promise((resolve) => setTimeout(resolve, 100))

test('the bundle exposes the device bridge and the embedded WeChat host', () => {
  assert.ok(plugin.inject.includes('webServer'))
  assert.ok(plugin.inject.includes('connection'))
  assert.ok(plugin.inject.includes('tools'))
  assert.deepEqual(
    routes.map((route) => route.path).sort(),
    ['/dsh-device-bridge', '/dsh-wechat-channel/api'],
  )
  assert.deepEqual(tools.map((tool) => tool.name), ['wechat_send_attachment'])
})

test.after(async () => {
  for (const dispose of disposers.reverse()) {
    try { await dispose() } catch {}
  }
  rmSync(process.env.DSH_HOME, { recursive: true, force: true })
})
