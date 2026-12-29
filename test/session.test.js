const test = require('node:test')
const assert = require('node:assert/strict')
const { Session } = require('../out/host/codex/session')
const { Client, approval } = require('../out/host/codex/client')
function mock(policy) {
  class Server {
    constructor(_, cwd, emit) {
      this.emit = emit
      this.sent = []
    }
    connect() {
      return {
        thread: { id: 'thread', turns: [] },
        approvalPolicy: policy,
        sandbox: { type: 'readOnly' },
      }
    }
    start(id, text) {
      this.text = text
      return { turn: { id: 'turn' } }
    }
    write(msg) {
      this.sent.push(msg)
    }
    close() {
      this.closed = true
    }
    request() {
      return Promise.resolve()
    }
  }
  return new Session(
    () => '',
    () => {},
    Server,
  )
}
const methods = [
  'item/commandExecution/requestApproval',
  'item/fileChange/requestApproval',
  'item/permissions/requestApproval',
]
const params = {
  threadId: 'thread',
  permissions: { network: { enabled: true } },
}
test('never never offers approvals or grants extra rights', async () => {
  const s = mock('never')
  await s.send({ text: 'go' })
  for (const [id, method] of methods.entries()) {
    s.client.emit({ id, method, params })
    assert.equal(s.requests.size, 0)
    assert.deepEqual(
      s.client.sent.at(-1).result,
      id === 2 ? { permissions: {}, scope: 'turn' } : { decision: 'decline' },
    )
  }
})
test('on-request only grants after an explicit choice and never for the session', async () => {
  const s = mock('on-request')
  await s.send({ text: 'go' })
  for (const [id, method] of methods.entries()) {
    s.client.emit({ id, method, params })
    assert.equal(s.client.sent.length, id)
    s.answer(id, true)
    s.answer(id, true)
    assert.deepEqual(
      s.client.sent.at(-1).result,
      id === 2
        ? { permissions: params.permissions, scope: 'turn' }
        : { decision: 'accept' },
    )
  }
  assert.equal(approval('unknown', params, true), undefined)
})
test('start and turn do not override defaults, resume checks effective permissions', async () => {
  const c = Object.create(Client.prototype)
  c.cwd = '/project'
  c.write = () => {}
  const calls = []
  c.request = async (method, p) => {
    calls.push([method, p])
    return {
      approvalPolicy: 'never',
      sandbox: {
        type: method === 'thread/resume' ? 'dangerFullAccess' : 'readOnly',
      },
    }
  }
  await c.connect()
  assert.deepEqual(calls.at(-1), ['thread/start', { cwd: c.cwd }])
  await c.start('t', 'go')
  assert.deepEqual(Object.keys(calls.at(-1)[1]), ['threadId', 'input'])
  await assert.rejects(c.connect('t'), /permissions/)
  assert.equal(calls.at(-1)[1].sandbox, 'read-only')
})
test('queue serializes and interrupt clears queued work', async () => {
  const s = mock('never')
  for (const text of ['a', 'b', 'c']) await s.send({ text, enqueue: true })
  const first = s.client
  const done = {
    method: 'turn/completed',
    params: { turn: { id: 'turn', status: 'completed' } },
  }
  first.emit(done)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(s.client.text, 'b')
  first.emit(done)
  assert.equal(s.queue.length, 1)
  s.stop()
  assert.equal(s.queue.length, 0)
  s.client.emit(done)
  assert.equal(s.client, null)
})
test('a failed turn cannot start dependent work', async () => {
  const s = mock('never')
  await s.send({ text: 'first' })
  await s.send({ text: 'next', enqueue: true })
  s.client.emit({
    method: 'turn/completed',
    params: {
      turn: { id: 'turn', status: 'failed', error: { message: 'offline' } },
    },
  })
  assert.equal(s.client, null)
  assert.match(s.rows.at(-1).text, /next/)
})

test('each queued task keeps its selected model and reasoning effort without permission overrides', async () => {
  const c = Object.create(Client.prototype)
  const calls = []
  c.request = async (method, params) => {
    calls.push({ method, params })
    return { turn: { id: 'turn' } }
  }
  const s = mock('never')
  s.Transport.prototype.start = c.start.bind(c)
  await s.send({
    text: 'first',
    model: 'model-a',
    effort: 'low',
    approvalPolicy: 'never',
  })
  await s.send({
    text: 'second',
    enqueue: true,
    model: 'model-b',
    effort: 'high',
    sandboxPolicy: {},
  })
  s.client.emit({
    method: 'turn/completed',
    params: { turn: { id: 'turn', status: 'completed' } },
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    calls.map(({ params: { input, ...rest } }) => rest),
    [
      { threadId: 'thread', model: 'model-a', effort: 'low' },
      { threadId: 'thread', model: 'model-b', effort: 'high' },
    ],
  )
})

test('a busy writer retries resume three times, without ever forking or sending a turn', async (t) => {
  const c = Object.create(Client.prototype)
  c.cwd = '/project'
  c.initialize = async () => {}
  const calls = [],
    delays = []
  t.mock.method(global, 'setTimeout', (fn, ms) => {
    delays.push(ms)
    fn()
  })
  c.request = async (method) => {
    calls.push(method)
    if (method === 'thread/start')
      return { approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } }
    throw Error('thread already has an active writer')
  }
  await assert.rejects(c.connect('thread'), /active writer/)
  assert.deepEqual(delays, [250, 500, 750])
  assert.deepEqual(calls, ['thread/start', ...Array(4).fill('thread/resume')])
})

test('direct messages steer only the current turn, including during startup', async () => {
  const s = mock('never')
  const opening = s.send({ text: 'start' })
  const calls = []
  s.client.request = async (method, params) => calls.push({ method, params })
  s.send({ text: 'while connecting' })
  await opening
  await s.send({ text: 'later', title: 'later', enqueue: true })
  await s.send({ text: 'right now', model: 'ignored', effort: 'high' })
  assert.deepEqual(
    calls,
    ['while connecting', 'right now'].map((text) => ({
      method: 'turn/steer',
      params: {
        threadId: 'thread',
        expectedTurnId: 'turn',
        input: [{ type: 'text', text, text_elements: [] }],
      },
    })),
  )
  assert.equal(s.queue.length, 1)
  assert.equal(s.rows.at(-1).text, 'right now')
  s.client.request = async () => {
    throw Error('turn mismatch')
  }
  await s.send({ text: 'not delivered' })
  assert.match(
    s.rows.at(-1).text,
    /Message not sent.*turn mismatch\nnot delivered/,
  )
  assert.equal(s.queue.length, 1)
})

test('queue editing uses stable IDs and returns original inputs and attachments', async () => {
  const s = mock('never')
  await s.send({ text: 'first' })
  for (const input of ['one', 'two'])
    s.send({
      input,
      text: input + ' [attachment]',
      title: input,
      enqueue: true,
      attachments: [{ name: input }],
    })
  const [first, second] = s.queue
  assert.equal(s.takeQueued(first.id).input, 'one')
  assert.equal(s.takeQueued(first.id), undefined)
  assert.equal(s.queue.length, 1)
  assert.deepEqual(s.takeQueued(second.id).attachments, [{ name: 'two' }])
  assert.equal(s.queue.length, 0)
})
