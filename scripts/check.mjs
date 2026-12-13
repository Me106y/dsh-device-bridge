#!/usr/bin/env node
/**
 * M0 static checks: manifest shape, locale metadata, and the duplicated client
 * constants. Run with `node scripts/check.mjs`.
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const plugin = join(root, 'packages/plugin')
const failures = []

function check(condition, message) {
  if (!condition) failures.push(message)
}

const manifest = JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8'))
check(manifest.name === 'dsh-device-bridge', 'package name must be dsh-device-bridge')
check(manifest.type === 'module', 'package must be ESM')
check(manifest.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch missing')
check(manifest.dsh?.client?.platform === 'web', 'dsh.client.platform must be web')
check(manifest.exports?.['.'] === './index.js', 'host export missing')
check(manifest.exports?.['./client'] === './client.js', 'client export missing')
for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'docs/DETAIL.md']) {
  check(existsSync(join(plugin, file)), `missing ${file}`)
}
for (const file of [
  'vendor/wechat/index.js',
  'vendor/wechat/worker.js',
  'vendor/wechat/LICENSE',
  'vendor/wechat/UPSTREAM.md',
]) {
  check(existsSync(join(plugin, file)), `missing ${file}`)
}
check(manifest.files?.includes('vendor'), 'manifest files must include vendor')
check(Boolean(manifest.dependencies?.qrcode), 'manifest must depend on qrcode')
check(Boolean(manifest.dependencies?.['json-bigint']), 'manifest must depend on json-bigint')

const protocol = readFileSync(join(plugin, 'src/protocol.js'), 'utf8')
const client = readFileSync(join(plugin, 'client.js'), 'utf8')
for (const marker of ["PROTOCOL_VERSION = 1", "PLUGIN_VERSION = '0.1.0-m0'", "ROUTE_PREFIX = '/dsh-device-bridge'"]) {
  check(protocol.includes(marker), `protocol.js missing ${marker}`)
}
check(client.includes("'/dsh-device-bridge/v1'"), 'client API prefix drifted from protocol.js')
check(client.includes("id: 'dsh-device-bridge'"), 'client factory id must equal the package name')

for (const locale of ['en', 'zh']) {
  const file = join(plugin, 'locale', `${locale}.json`)
  const data = JSON.parse(readFileSync(file, 'utf8'))
  check(Boolean(data.meta?.title), `${locale}.json meta.title missing`)
  check(Boolean(data.meta?.description), `${locale}.json meta.description missing`)
  const detail = data.meta?.detail
  check(Boolean(detail) && existsSync(join(plugin, detail)), `${locale}.json meta.detail does not resolve`)
}

const patch = readFileSync(join(plugin, 'cordis.patch.yml'), 'utf8')
check(patch.includes("name: 'dsh-device-bridge'"), 'cordis.patch.yml must insert dsh-device-bridge')

const host = await import(join(plugin, 'index.js'))
check(host.name === 'dsh-device-bridge', 'host name export mismatch')
check(typeof host.apply === 'function', 'host apply export missing')
check(Array.isArray(host.inject) && host.inject.includes('webServer'), 'host must inject webServer')
check(Array.isArray(host.inject) && host.inject.includes('tools'), 'host must inject tools for WeChat')
check(Array.isArray(host.inject) && host.inject.includes('connection'), 'host must inject connection for WeChat')

const wechat = await import(join(plugin, 'vendor/wechat/index.js'))
check(typeof wechat.apply === 'function', 'embedded WeChat apply export missing')
check(Array.isArray(wechat.inject) && wechat.inject.includes('webServer'), 'embedded WeChat inject missing webServer')
for (const name of wechat.inject ?? []) {
  check(host.inject.includes(name), `host must inject ${name} for the embedded WeChat host`)
}

if (failures.length > 0) {
  console.error(`dsh-device-bridge: ${failures.length} check(s) failed`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log('dsh-device-bridge: checks passed')
