import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * The plugin runs inside the Desktop main process, where DSH_INSTALL_DIR is not
 * exported; derive the installation root from the Electron resources path.
 */
function installDir() {
  const candidates = [
    process.env.DSH_INSTALL_DIR,
    process.resourcesPath ? join(process.resourcesPath, 'app.asar', 'dsh') : null,
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'package.json'))) return candidate
  }
  throw new Error(`cannot locate the DSH installation (tried ${candidates.join(', ')})`)
}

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
  const requireFromDsh = createRequire(join(installDir(), 'package.json'))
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
    createUserMessage: llm.createUserMessage,
    createAssistantMessage: llm.createAssistantMessage,
  }
  return modules
}

/** Probe sessions; kept on globalThis so a hot-reloaded module shares them. */
const REGISTRY = Symbol.for('dsh-device-bridge.stubs')
const stubs = (globalThis[REGISTRY] ??= new Map())

function textOf(message) {
  const blocks = message?.content
  if (!Array.isArray(blocks)) return ''
  return blocks.filter((block) => block?.type === 'text').map((block) => block.text).join('\n').trim()
}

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
    hooks: null,
    cancel() { this.hooks?.cancel?.() },
    whenIdle: async () => {},
    runMaintenance: (task) => task(new AbortController().signal),
    send(message, target, wakeup) {
      if (!wakeup) return
      const text = textOf(message)
      if (text) this.hooks?.prompt?.(text, target === 'next-step' ? 'steer' : 'queue')
    },
    followup(message) {
      const text = textOf(message)
      if (text) this.hooks?.prompt?.(text, 'queue')
    },
    steer(message) {
      const text = textOf(message)
      if (text) this.hooks?.prompt?.(text, 'steer')
    },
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

/**
 * Publish one realistic turn: durable envelope, live deltas, durable settlement.
 * The UI groups live chunks by the durable turn/step opening, so the probe must
 * create that envelope before streaming.
 */
export async function streamDemo(ctx, sessionId, text = '你好，来自另一台设备的会话。') {
  const entry = stubs.get(sessionId)
  if (!entry) throw new Error('unknown stub session')
  const { agentEvents, LlmAttemptId, createUserMessage, createAssistantMessage } = await loadModules()
  const { session } = entry

  const opening = session.append([
    ['turn/start', { turn: 1 }],
    ['user/message', createUserMessage({
      content: [{ type: 'text', text: '（设备 A 的探测消息）' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' }],
    ['step/start', { turn: 1, step: 1 }],
  ])
  if (opening.length !== 3) throw new Error('turn envelope append failed')

  const dispatch = agentEvents(ctx, entry.stub)
  const attemptId = LlmAttemptId(`probe-${randomUUID()}`)
  let revision = 1
  dispatch.emit('agent/assistant-stream', {
    frame: { type: 'start', attemptId, revision, turn: 1, step: 1 },
  })
  const chunks = [...text]
  for (let i = 0; i < chunks.length; i += 1) {
    revision += 1
    dispatch.emit('agent/assistant-stream', {
      frame: {
        type: 'chunk', attemptId, revision, index: i, time: Date.now(),
        chunk: { type: 'text-delta', index: 0, text: chunks[i] },
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 90))
  }
  revision += 1
  const settlement = session.append([[
    'assistant/message',
    {
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text }],
        source: { provider: 'device-bridge', model: 'probe' },
      }),
      stream: [],
    },
    { surfaceOp: 'append' },
  ]])
  const seq = settlement[0]?.seq
  dispatch.emit('agent/assistant-stream', {
    frame: {
      type: 'end', attemptId, revision, index: chunks.length,
      outcome: { kind: 'committed', eventType: 'assistant/message', seq },
    },
  })
  session.append([
    ['step/end', { turn: 1, step: 1 }],
    ['turn/end', { turn: 1, reason: { kind: 'completed' } }],
  ])
  await entry.handle.flush()
  return { sessionId, frames: chunks.length + 2, seq }
}

/** Publish one live assistant frame through the stub's agent scope. */
export async function emitStreamFrame(ctx, sessionId, frame) {
  const entry = stubs.get(sessionId)
  if (!entry) return
  const { agentEvents } = await loadModules()
  entry.frames = (entry.frames ?? 0) + 1
  agentEvents(ctx, entry.stub).emit('agent/assistant-stream', { frame })
}

/** Test hook: route text through the stub's followup (as the chat surface would). */
export async function sayToStub(ctx, sessionId, text) {
  const entry = stubs.get(sessionId)
  if (!entry) throw new Error('unknown stub session')
  const { createUserMessage } = await loadModules()
  entry.stub.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
}

/** Attach remote-side behavior to a stub (prompt/cancel forwarding). */
export function setStubHooks(sessionId, hooks) {
  const entry = stubs.get(sessionId)
  if (entry) entry.stub.hooks = hooks
}

/** Append already-normalized event inputs to a stub session (M1 mirroring). */
export function appendStubEvents(sessionId, inputs) {
  const entry = stubs.get(sessionId)
  if (!entry) throw new Error('unknown stub session')
  const appended = entry.session.append(inputs)
  entry.appended = (entry.appended ?? 0) + appended.length
  return appended
}

/** Record one polling attempt for the debug endpoint. */
export function notePoll(sessionId, { at = Date.now(), error = null } = {}) {
  const entry = stubs.get(sessionId)
  if (!entry) return
  entry.lastPoll = at
  entry.lastPollError = error
}

/** Debug view of one stub: how much was appended and the last poll result. */
export function stubStats(sessionId) {
  const entry = stubs.get(sessionId)
  if (!entry) return null
  return {
    appended: entry.appended ?? 0,
    frames: entry.frames ?? 0,
    lastPoll: entry.lastPoll ?? null,
    lastPollError: entry.lastPollError ?? null,
  }
}

/** The live Session of a stub, or undefined. */
export function stubSession(sessionId) {
  return stubs.get(sessionId)?.session
}

export function disposeStub(sessionId) {
  stubs.delete(sessionId)
}

export function listStubs() {
  return [...stubs.keys()]
}
