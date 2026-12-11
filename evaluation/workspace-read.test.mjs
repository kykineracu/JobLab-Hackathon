import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkspaceRead } from '../src/workspace-read.ts'

test('reuses a fresh read and keeps recent data visible during refresh', async (t) => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  let count = 0
  const cached = createWorkspaceRead(async () => ++count)
  const first = cached.read()
  assert.equal(cached.read(), first)
  assert.equal(await first, 1)
  assert.equal(await cached.read(), 1)

  now = 10_000
  const refresh = cached.read()
  assert.equal(cached.peek(), 1)
  assert.equal(await refresh, 2)

  now = 60_000
  assert.equal(cached.peek(), undefined)
  assert.equal(await cached.read(), 3)
})

test('an in-flight response cannot restore invalidated data', async () => {
  const resolve = []
  const cached = createWorkspaceRead(() => new Promise((done) => resolve.push(done)))
  const oldRead = cached.read()
  cached.invalidate()
  const newRead = cached.read()
  resolve[1]('fresh')
  assert.equal(await newRead, 'fresh')
  resolve[0]('obsolete')
  await oldRead
  assert.equal(cached.peek(), 'fresh')
})

test('an unsuccessful read can be retried', async () => {
  let first = true
  const cached = createWorkspaceRead(async () => {
    if (!first) return 'recovered'
    first = false
    throw new Error('request failed')
  })
  await assert.rejects(cached.read(), /request failed/)
  assert.equal(await cached.read(), 'recovered')
})
