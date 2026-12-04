import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

/**
 * M0 experiments for the mirrored-session design:
 *  - R1: create a stub session plus a pre-registered stub Agent, so the Web
 *    client's `activate:true` follow path resolves the stub instead of resuming
 *    a local agent loop.
 *  - R4: publish synthetic `agent/assistant-stream` frames and check that the
 *    native chat surface renders them.
 *
 * The Harness packages are resolved from the running installation: a profile
 * plugin cannot import them directly, and this Desktop build keeps them inside
 * app.asar.
 */

let modules = null

async function loadModules() {
  if (modules) return modules
  const requireFromDsh = createRequire(`${process.env.DSH_INSTALL_DIR}/package.json`)
  const load = async (specifier) => {
    try {
      return await import(specifier)
    } catch {
      return await import(pathToFileURL(requireFromDsh.resolve(specifier)).href)
    }
  }
  const [scope, agent, llm] = await Promise.all([
    load('@deepseek-ai/dsh-scope'),
    load('@deepseek-ai/dsh-agent'),
    load('@deepseek-ai/dsh-llm'),
  ])
  modules = {
    createScope: scope.createScope,
    agentEvents: agent.agentEvents,
    LlmAttemptId: llm.LlmAttemptId ?? ((value) => value),
  }
  return modules
}

/** Probe sessions; kept on globalThis so a hot-reloaded module shares them. */
const REGISTRY = Symbol.for('dsh-device-bridge.stubs')
const stubs = (globalThis[REGISTRY] ??= new Map())

function makeStub(ctx, session, createScope) {
  const inbox = {
    nextTurn: [],
    nextStep: [],
    clear() {},
    append() {},
    prepend() {},
    replace() { return false },
    remove() { return false },
    splice() { return [] },
  }
  const stub = {
    id: session.id,
    session,
    options: {},
    status: 'idle',
    model: { current: () => undefined, select() {} },
    inbox,
    ctx: ctx,
    cancel() {},
    whenIdle: async () => {},
    runMaintenance: (task) => task(new AbortController().signal),
    send() {},
    followup() {},
    steer() {},
    inject() {},
  }
  stub.ctx = createScope(ctx, stub).ctx
  return stub
}

/**
 * Create a persisted stub session and register its Agent before the caller can
 * open it. Order matters: prepare -> persist -> enter/announce -> register.
 */
export async function createStubSession(ctx, options = {}) {
  const { createScope } = await loadModules()
  const id = `device-bridge-${randomUUID()}`
  const cwd = options.cwd || tmpdir()
  const session = ctx.sessions.prepare(id, { meta: { cwd } })
  const handle = await ctx.sessionPersistence.create(session.header, {
    inheritedEventCount: session.inheritedEventCount,
  })
  const detachSession = ctx.sessions.enter(session)
  ctx.sessions.announce(session)
  ctx.effect(() => detachSession, `device-bridge: session ${id}`)

  const stub = makeStub(ctx, session, createScope)
  const detachAgent = ctx.agents.register(stub)
  ctx.effect(() => detachAgent, `device-bridge: agent ${id}`)
  // The client's follow path activates only after it can see the Agent, so do
  // not hand out the id before `agents.get` resolves to the stub.
  for (let attempt = 0; attempt < 100 && !ctx.agents.get(id); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  if (!ctx.agents.get(id)) throw new Error('stub agent did not register')

  stubs.set(id, { session, handle, stub, ctx })
  return { sessionId: id, cwd }
}

/** Publish one live assistant stream: start, deltas, end. */
export async function streamDemo(ctx, sessionId, text = '你好，来自另一台设备的会话。') {
  const entry = stubs.get(sessionId)
  if (!entry) throw new Error('unknown stub session')
  const { agentEvents, LlmAttemptId } = await loadModules()
  const dispatch = agentEvents(ctx, entry.stub)
  const attemptId = LlmAttemptId(`probe-${randomUUID()}`)
  let revision = 1
  dispatch.emit('agent/assistant-stream', {
    frame: { type: 'start', attemptId, revision, turn: 1, step: 1 },
  })
  const chunks = [...text]
  for (let i = 0; i < chunks.length; i += 1) {
    revision += 1
    const time = Date.now()
    dispatch.emit('agent/assistant-stream', {
      frame: {
        type: 'chunk', attemptId, revision, index: i, time,
        chunk: { type: 'text-delta', index: 0, text: chunks[i] },
      },
    })
  }
  revision += 1
  dispatch.emit('agent/assistant-stream', {
    frame: { type: 'end', attemptId, revision, index: chunks.length, outcome: { kind: 'abandoned' } },
  })
  entry.handle.flush().catch(() => {})
  return { sessionId, frames: chunks.length + 2 }
}

export function disposeStub(sessionId) {
  stubs.delete(sessionId)
}

export function listStubs() {
  return [...stubs.keys()]
}
