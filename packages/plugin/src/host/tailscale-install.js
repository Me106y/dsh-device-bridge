import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const INDEX_URL = 'https://pkgs.tailscale.com/stable/'
const APP_PATH = '/Applications/Tailscale.app'

const jobs = new Map()

export function getInstallJob(id) {
  return jobs.get(id) ?? null
}

function log(job, line) {
  job.log.push(`${new Date().toISOString()} ${line}`)
  job.updatedAt = Date.now()
}

async function latestMacPackage() {
  const response = await fetch(INDEX_URL, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`package index answered ${response.status}`)
  const html = await response.text()
  const versions = [...html.matchAll(/Tailscale-([0-9]+\.[0-9]+\.[0-9]+)-macos\.pkg/g)]
    .map((match) => match[1])
  if (versions.length === 0) throw new Error('no macOS package listed in the stable index')
  versions.sort((a, b) => {
    const pa = a.split('.').map(Number)
    const pb = b.split('.').map(Number)
    for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pb[i] - pa[i]
    return 0
  })
  const version = versions[0]
  return { version, pkgUrl: `${INDEX_URL}Tailscale-${version}-macos.pkg` }
}

async function runInstall(job) {
  let dir
  try {
    job.status = 'running'
    job.step = 'resolving'
    log(job, 'looking up the latest stable macOS package')
    const { version, pkgUrl } = await latestMacPackage()
    job.version = version
    log(job, `latest stable: ${version}`)

    job.step = 'downloading'
    log(job, `downloading ${pkgUrl}`)
    const pkgResponse = await fetch(pkgUrl, { signal: AbortSignal.timeout(180_000) })
    if (!pkgResponse.ok) throw new Error(`package download answered ${pkgResponse.status}`)
    const bytes = Buffer.from(await pkgResponse.arrayBuffer())
    const digest = createHash('sha256').update(bytes).digest('hex')
    log(job, `downloaded ${(bytes.length / 1024 / 1024).toFixed(1)} MiB, sha256 ${digest.slice(0, 16)}…`)

    job.step = 'verifying'
    const checksumResponse = await fetch(`${pkgUrl}.sha256`, { signal: AbortSignal.timeout(20_000) })
    if (!checksumResponse.ok) throw new Error(`checksum download answered ${checksumResponse.status}`)
    const expected = (await checksumResponse.text()).trim().split(/\s+/)[0].toLowerCase()
    if (!/^[0-9a-f]{64}$/.test(expected)) throw new Error('published checksum is not a sha256 digest')
    if (expected !== digest) throw new Error(`checksum mismatch: published ${expected.slice(0, 16)}…, got ${digest.slice(0, 16)}…`)
    log(job, 'checksum matches the published sha256')

    dir = await mkdtemp(join(tmpdir(), 'dsh-device-bridge-'))
    const file = join(dir, `Tailscale-${version}-macos.pkg`)
    await writeFile(file, bytes, { mode: 0o600 })

    try {
      const signature = await execFileAsync('pkgutil', ['--check-signature', file], { timeout: 60_000 })
      const text = `${signature.stdout}\n${signature.stderr}`
      if (!/Developer ID Installer: Tailscale/i.test(text)) {
        throw new Error('package is not signed by Tailscale’s Developer ID Installer certificate')
      }
      log(job, 'Apple signature verified (Developer ID Installer: Tailscale)')
    } catch (error) {
      if (String(error?.message ?? '').includes('not signed by Tailscale')) throw error
      throw new Error(`signature check failed: ${String(error?.stderr ?? error?.message ?? error).trim()}`)
    }

    job.step = 'waiting-for-admin'
    log(job, 'asking macOS for administrator approval (password dialog)')
    const escaped = file.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    await execFileAsync('osascript', [
      '-e',
      `do shell script "/usr/sbin/installer -pkg \\"${escaped}\\" -target /" with administrator privileges`,
    ], { timeout: 15 * 60_000, maxBuffer: 4 * 1024 * 1024 })

    job.step = 'installing'
    log(job, 'installer finished')
    if (!existsSync(APP_PATH)) throw new Error('Tailscale.app is missing after installation')
    log(job, 'Tailscale.app is present')

    job.step = 'launching'
    try {
      await execFileAsync('open', ['-a', 'Tailscale'], { timeout: 30_000 })
      log(job, 'launched Tailscale; finish the login in its window')
    } catch {
      log(job, 'could not launch Tailscale automatically; open it from Applications')
    }

    job.status = 'done'
    job.step = 'done'
  } catch (error) {
    job.status = 'error'
    job.step = 'error'
    job.error = String(error?.message ?? error)
    log(job, `failed: ${job.error}`)
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Start an asynchronous install; the UI polls {@link getInstallJob}. */
export function startInstall() {
  const id = randomUUID()
  const job = {
    id,
    status: 'running',
    step: 'queued',
    version: null,
    error: null,
    log: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  jobs.set(id, job)
  void runInstall(job)
  return id
}

export function installSupported() {
  return process.platform === 'darwin'
}
