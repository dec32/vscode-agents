const test = require('node:test')
const assert = require('node:assert/strict')
const { Sessions } = require('../out/host/sessions')
class Fake {
  constructor(bin, cwd, event) {
    this.cwd = cwd
    this.emit = event
    this.writes = []
  }
  connect() {
    return {
      thread: { id: this.cwd },
      approvalPolicy: 'on-request',
      sandbox: { type: 'workspaceWrite' },
    }
  }
  start(id, text) {
    this.text = text
    return { turn: { id: 'turn' } }
  }
  write(m) {
    this.writes.push(m)
  }
  close() {
    this.closed = true
  }
  request() {
    return Promise.resolve()
  }
  done() {
    this.emit({
      method: 'turn/completed',
      params: { turn: { id: 'turn', status: 'completed' } },
    })
  }
}
const setup = () =>
  new Sessions(
    () => '',
    () => {},
    () => {},
    Fake,
  )
test('parallel tasks keep separate clients, queues, results, and approvals even with identical request IDs', async () => {
  const pool = setup(),
    a = pool.create('/a')
  const start = pool.send(a, { title: 'A', text: 'A' })
  const b = pool.create('/b')
  await Promise.all([start, pool.send(b, { title: 'B', text: 'B' })])
  const first = a.session.client,
    second = b.session.client
  await pool.send(b, { text: 'queued', enqueue: true })
  assert.equal(pool.tasks().length, 2)
  for (const c of [first, second])
    c.emit({
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: { threadId: c.cwd },
    })
  assert.ok(pool.tasks().every((t) => t.status === 'attention'))
  pool.select(a)
  a.session.answer(1, true)
  assert.equal(first.writes[0].result.decision, 'accept')
  assert.equal(second.writes.length, 0)
  b.session.answer(1, false)
  assert.equal(second.writes[0].result.decision, 'decline')
  second.done()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(b.session.client.text, 'queued')
  assert.equal(pool.tasks().length, 2)
  b.session.client.done()
  assert.equal(pool.tasks().find((t) => t.key === b.key).status, 'done')
  assert.equal(a.session.client, first)
  pool.select(b)
  assert.equal(pool.tasks().filter((t) => t.status === 'running').length, 1)
  first.done()
  pool.dispose()
})
test('stopping one conversation never closes its neighbor', async () => {
  const pool = setup(),
    a = pool.create('/a')
  await pool.send(a, { text: 'first' })
  const b = pool.create('/b')
  await pool.send(b, { text: 'second' })
  a.session.stop()
  a.session.client.done()
  assert.equal(a.session.client, null)
  assert.ok(b.session.client && !b.session.client.closed)
  pool.dispose()
  assert.equal(b.session.client.closed, true)
})

test('live tasks stay active during connection and transient idle events, including across projects', async () => {
  const { sessionGroups } = require('../out/shared/sessionGroups')
  const pool = setup()
  const slot = pool.create('/a')
  const pending = pool.send(slot, { title: 'Work', text: 'Work' })
  const groups = () =>
    sessionGroups(
      { key: pool.current.key, tasks: pool.tasks() },
      { items: [{ id: '/a', cwd: '/a', status: 'attention', unread: false }] },
    )
  assert.equal(groups().active[0].status, 'running')
  await pending
  pool.create('/b')
  slot.session.client.emit({
    method: 'thread/status/changed',
    params: { threadId: '/a', status: { type: 'idle' } },
  })
  assert.deepEqual(
    groups().active.map((t) => t.key),
    [slot.key],
  )
  assert.equal(groups().recent.length, 0)
  slot.session.client.done()
  assert.equal(groups().active[0].status, 'done')
  assert.equal(groups().active[0].unread, true)
  pool.select(slot)
  assert.equal(groups().active.length, 0)
  pool.dispose()
})

test('changing the draft project preserves draft identity and never retargets a started thread', async () => {
  const pool = setup()
  const draft = pool.create('/a', { projectId: 'a' })
  draft.attachments.push({ name: 'notes' })
  assert.equal(pool.changeDraftProject('/b', 'b'), true)
  assert.equal(pool.current, draft)
  assert.equal(draft.state.cwd, '/b')
  assert.equal(draft.session.projectId, 'b')
  assert.equal(draft.attachments[0].name, 'notes')
  const pending = pool.send(draft, { title: 'Work', text: 'Work' })
  assert.equal(pool.changeDraftProject('/c'), false)
  await pending
  assert.equal(draft.session.client.cwd, '/b')
  draft.session.client.done()
  assert.equal(pool.changeDraftProject('/c'), false)
  assert.equal(draft.state.cwd, '/b')
  pool.dispose()
})

test('only background completions get an unread marker until selected', async () => {
  const pool = setup()
  const a = pool.create('/a')
  await pool.send(a, { title: 'A', text: 'A' })
  const b = pool.create('/b')
  await pool.send(b, { title: 'B', text: 'B' })
  a.session.client.done()
  b.session.client.done()
  assert.equal(pool.tasks().find((t) => t.key === a.key).unread, true)
  assert.equal(pool.tasks().find((t) => t.key === b.key).unread, false)
  pool.select(a)
  assert.equal(a.unread, false)
  assert.ok(!pool.tasks().some((t) => t.unread))
  pool.dispose()
})

test('a question stays actionable until answered, independently of approval policy', async () => {
  const pool = setup()
  const slot = pool.create('/outside')
  await pool.send(slot, { title: 'Task', text: 'Go' })
  const c = slot.session.client
  const questions = [
    {
      id: 'choice',
      question: 'Choose',
      options: [{ label: 'One' }, { label: 'Two' }],
    },
    { id: 'note', question: 'Explain', options: null },
  ]
  c.emit({
    id: 7,
    method: 'item/tool/requestUserInput',
    params: { threadId: '/outside', questions },
  })
  pool.create('/workspace')
  assert.equal(c.writes.length, 0)
  assert.equal(pool.tasks()[0].waiting, true)
  assert.equal(pool.tasks()[0].status, 'attention')
  assert.deepEqual(slot.state.requests[0].questions, questions)
  slot.session.answer(7, false, ['invalid', 'text'])
  assert.equal(c.writes.length, 0)
  slot.session.answer(7, false, ['Two', 'text'])
  assert.deepEqual(c.writes, [
    {
      id: 7,
      result: {
        answers: { choice: { answers: ['Two'] }, note: { answers: ['text'] } },
      },
    },
  ])
  assert.equal(pool.tasks()[0].status, 'running')
  c.emit({
    id: 8,
    method: 'item/tool/requestUserInput',
    params: { threadId: '/outside', questions },
  })
  c.emit({
    method: 'serverRequest/resolved',
    params: { threadId: '/outside', requestId: 8 },
  })
  assert.equal(pool.tasks()[0].status, 'running')
  c.done()
  pool.dispose()
})
