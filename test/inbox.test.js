const test = require('node:test')
const assert = require('node:assert/strict')
const { Inbox } = require('../out/host/inbox')
const { sessionGroups } = require('../out/shared/sessionGroups')
test('completed history starts quiet, new results stay until opened, then remain read after reload', () => {
  const saved = new Map()
  const storage = {
    get: (k) => saved.get(k),
    update: (k, v) => saved.set(k, v),
  }
  const inbox = new Inbox(storage)
  const old = { id: 'a', status: 'done', turnId: 'old' }
  const ended = { ...old, turnId: 'new' }
  assert.equal(inbox.observe(old).unread, false)
  inbox.observe({ ...ended, status: 'running' })
  assert.equal(inbox.observe(ended).unread, true)
  inbox.flush()
  const restored = new Inbox(storage)
  assert.equal(restored.observe(ended).unread, true)
  restored.mark(ended, false)
  assert.equal(new Inbox(storage).observe(ended).unread, false)
})
test('unread failures and completions move from active to recent when read', () => {
  const inbox = new Inbox()
  const items = [
    { id: 'a', status: 'done' },
    { id: 'b', status: 'attention', waiting: true },
    { id: 'c', status: 'failed' },
    { id: 'd', status: 'done' },
    { id: 'e', status: 'running' },
  ]
  inbox.mark(items[2], true)
  inbox.mark(items[3], true)
  const groups = () =>
    sessionGroups(
      { thread: 'a' },
      { items: items.map((t) => inbox.observe(t)) },
    )
  assert.deepEqual(
    groups().active.map((t) => t.id),
    ['b', 'c', 'd', 'e'],
  )
  assert.deepEqual(
    groups().recent.map((t) => t.id),
    ['a'],
  )
  assert.deepEqual(
    groups()
      .active.filter((t) => t.unread)
      .map((t) => t.id),
    ['c', 'd'],
  )
  for (const t of items) inbox.mark(t, false)
  assert.deepEqual(
    groups().active.map((t) => t.id),
    ['b', 'e'],
  )
  assert.deepEqual(
    groups().recent.map((t) => t.id),
    ['a', 'c', 'd'],
  )
})
test('unread local completions appear once in active and retain their task key', () => {
  const task = { key: 'k', id: 'a', status: 'done', unread: true }
  const groups = sessionGroups(
    { tasks: [task] },
    { items: [{ id: 'a', status: 'done' }] },
  )
  assert.equal(groups.active.length, 1)
  assert.equal(groups.recent.length, 0)
  assert.equal(groups.active[0].key, task.key)
  assert.equal(groups.active[0].unread, true)
})

test('reclassifying an old failure does not create a new unread result', () => {
  const inbox = new Inbox()
  inbox.mark({ id: 't', turnId: 'old', status: 'attention' }, false)
  assert.equal(
    inbox.observe({ id: 't', turnId: 'old', status: 'failed' }).unread,
    false,
  )
  assert.equal(
    inbox.observe({ id: 't', turnId: 'new', status: 'failed' }).unread,
    true,
  )
})
