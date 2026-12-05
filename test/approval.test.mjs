import assert from 'node:assert/strict'
import test from 'node:test'

const remote = await import('../packages/plugin/src/host/remote.js')

// The bridge is process-wide: register the probe context once.
const handlers = []
remote.ensureApprovalBridge({ on: (name, handler) => { handlers.push({ name, handler }); return () => {} } })
const handler = handlers.find((entry) => entry.name === 'approval/request').handler

async function ask(sessionId, watcher) {
  remote.addWatcher(sessionId, watcher)
  const pending = handler({ agent: { session: { id: sessionId } }, toolName: 'bash', reason: 'test' }, () => 'unavailable')
  await new Promise((resolve) => setTimeout(resolve, 10))
  remote.removeWatcher(sessionId, watcher)
  return pending
}

test('no watcher leaves the local answerer in charge', async () => {
  let nextCalled = false
  const outcome = await handler({ agent: { session: { id: 'unwatched' } }, toolName: 'bash' }, () => {
    nextCalled = true
    return 'unavailable'
  })
  assert.equal(nextCalled, true)
  assert.equal(outcome, 'unavailable')
})

test('a watcher receives the request and its answer is honored', async () => {
  const received = []
  const watcher = (message) => received.push(message)
  const pending = ask('watched', watcher)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(received.length, 1)
  assert.equal(received[0].kind, 'approval')
  assert.equal(received[0].toolName, 'bash')
  assert.equal(remote.resolveApproval(received[0].id, 'allowed-once'), true)
  assert.equal(await pending, 'allowed-once')
  assert.equal(remote.resolveApproval(received[0].id, 'allowed-once'), false)
})

test('an unknown or malformed decision never grants', async () => {
  const received = []
  const pending = ask('watched-2', (message) => received.push(message))
  await new Promise((resolve) => setTimeout(resolve, 20))
  remote.resolveApproval(received[0].id, 'yes-please')
  assert.equal(await pending, 'unavailable')
})
