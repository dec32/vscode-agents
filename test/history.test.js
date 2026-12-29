const test = require('node:test')
const assert = require('node:assert/strict')
const { History } = require('../out/host/codex/history')
const { Session } = require('../out/host/codex/session')
const entry = {
  id: 'native',
  cwd: '/project',
  name: '  Native title  ',
  updatedAt: 123,
}
test('history sends exact cwd, filters before display, and paginates all providers', async () => {
  const calls = []
  class Fake {
    initialize() {}
    close() {}
    request(method, args) {
      assert.equal(method, 'thread/list')
      calls.push(args)
      return {
        data: [
          entry,
          { ...entry, id: 'child', cwd: '/project/sub' },
          { ...entry, id: 'hidden', archived: true },
        ],
        nextCursor: 'next',
      }
    }
  }
  const h = new History(() => '', Fake)
  await h.page('/project')
  assert.deepEqual([...h.entries.keys()], ['native'])
  assert.equal(h.entries.get('native').title, 'Native title')
  assert.equal(calls[0].cwd, entry.cwd)
  assert.deepEqual(calls[0].modelProviders, [])
  await h.page('/project', true)
  assert.equal(calls[1].cursor, 'next')
  h.all = true
  h.search = 'title'
  await h.page('/project')
  assert.equal(calls[2].cwd, undefined)
  assert.equal(calls[2].cursor, undefined)
  assert.equal(calls[2].searchTerm, 'title')
  assert.equal(h.entries.size, 2)
})
test('a slow response cannot overwrite the newly selected project', async () => {
  let release
  class Fake {
    initialize() {}
    close() {}
    request(method, { cwd }) {
      if (cwd === '/old')
        return new Promise((r) => {
          release = r
        })
      return { data: [entry] }
    }
  }
  const h = new History(() => '', Fake)
  const old = h.page('/old')
  await new Promise((r) => setImmediate(r))
  await h.page(entry.cwd)
  release({ data: [{ ...entry, id: 'old', cwd: '/old' }] })
  await old
  assert.deepEqual([...h.entries.keys()], ['native'])
})
test('preview reads without resuming and a locked thread only forks on explicit action', async () => {
  const calls = []
  class Fake {
    initialize() {}
    close() {}
    request(method, args) {
      calls.push(method)
      assert.deepEqual(args, { threadId: entry.id, includeTurns: true })
      return {
        thread: {
          ...entry,
          turns: [{ items: [{ id: 'row', type: 'agentMessage', text: 'hi' }] }],
        },
      }
    }
    connect(id, fork) {
      calls.push(fork ? 'fork' : 'resume')
      if (!fork) throw Error('already has an active writer')
      return {
        thread: { id: 'new' },
        sandbox: { type: 'readOnly' },
        approvalPolicy: 'on-request',
      }
    }
    start(id, text) {
      calls.push([id, text])
      return { turn: { id: 'turn' } }
    }
  }
  const s = new Session(
    () => '',
    () => {},
    Fake,
  )
  s.reset(entry.id, entry.cwd)
  await s.read(entry)
  assert.equal(s.rows[0].text, 'hi')
  assert.deepEqual(calls, ['thread/read'])
  await s.send({ text: 'hello' })
  assert.deepEqual(calls, ['thread/read', 'resume'])
  await s.fork()
  assert.equal(s.policy.includes('readOnly'), true)
  assert.deepEqual(calls.slice(2), ['fork', ['new', 'hello']])
})

test('browsing external history keeps the workspace process separate from the execution directory', async () => {
  const calls = []
  class Fake {
    constructor(bin, cwd) {
      this.cwd = cwd
    }
    initialize() {}
    close() {}
    request(method, args) {
      calls.push([method, this.cwd, args.cwd])
      if (method === 'thread/list') return { data: [entry] }
      return { thread: { ...entry, turns: [] } }
    }
    connect(id) {
      calls.push(['resume', this.cwd, id])
      return {
        thread: entry,
        approvalPolicy: 'never',
        sandbox: { type: 'dangerFullAccess' },
      }
    }
    start() {
      return { turn: { id: 'turn' } }
    }
  }
  const h = new History(() => '', Fake)
  await h.page(entry.cwd, false, '/workspace')
  const s = new Session(
    () => '',
    () => {},
    Fake,
  )
  s.reset(entry.id, entry.cwd)
  await s.read(entry, '/workspace')
  await s.send({ text: 'go' })
  assert.deepEqual(calls, [
    ['thread/list', '/workspace', entry.cwd],
    ['thread/read', '/workspace', undefined],
    ['resume', entry.cwd, entry.id],
  ])
})
test('native thread status respects waiting flags and checks unloaded turns without resuming', async () => {
  class Native {
    initialize() {}
    close() {}
    request(method) {
      assert.equal(method, 'thread/list')
      return {
        data: [
          {
            ...entry,
            id: 'a',
            status: { type: 'active', activeFlags: ['waitingOnApproval'] },
          },
          { ...entry, id: 'b', status: { type: 'notLoaded' } },
          { ...entry, id: 'c', status: { type: 'notLoaded' } },
        ],
      }
    }
    async latestTurn(id) {
      return { status: id === 'b' ? 'inProgress' : 'completed' }
    }
  }
  const h = new History(() => '', Native)
  await h.page(entry.cwd)
  assert.deepEqual(
    [...h.entries.values()].map((t) => t.status),
    ['attention', 'running', 'done'],
  )
})

test('global history supplements quiet projects and keeps the global cursor', async () => {
  const calls = []
  class Fake {
    initialize() {}
    close() {}
    request(method, query) {
      calls.push(query)
      if (query.cwd) return { data: [entry], nextCursor: 'local' }
      if (query.cursor) return { data: [entry] }
      return {
        data: [{ ...entry, id: 'other', cwd: '/other' }],
        nextCursor: 'global',
      }
    }
  }
  const h = new History(() => '', Fake)
  h.all = true
  await h.page(entry.cwd)
  assert.deepEqual([...h.entries.keys()], ['other', 'native'])
  await h.page(entry.cwd, true)
  assert.deepEqual([...h.entries.keys()], ['other', 'native'])
  assert.equal(calls[0].cwd, undefined)
  assert.equal(calls[1].cwd, entry.cwd)
  assert.equal(calls[2].cursor, 'global')
  assert.equal(calls[2].cwd, undefined)
})

test('global title search retains activity outside matching projects', async () => {
  class Fake {
    initialize() {}
    close() {}
    request(method, query) {
      assert.equal(query.cwd, undefined)
      if (query.searchTerm) return { data: [entry] }
      return {
        data: [
          {
            ...entry,
            id: 'busy',
            cwd: '/other',
            name: 'busy',
            status: { type: 'active' },
          },
          { ...entry, id: 'idle', cwd: '/other', name: 'idle' },
        ],
      }
    }
  }
  const h = new History(() => '', Fake)
  h.all = true
  h.search = 'native'
  await h.page('/other')
  const { sessionGroups } = require('../out/shared/sessionGroups')
  const { active, recent } = sessionGroups(
    {},
    {
      items: [...h.entries.values()],
      search: h.search,
    },
  )
  assert.deepEqual(
    active.map((t) => t.id),
    ['busy'],
  )
  assert.deepEqual(
    recent.map((t) => t.id),
    ['native'],
  )
})

test('rename writes the Codex thread name without resuming or marking it read', async () => {
  const calls = []
  class Fake {
    initialize() {}
    close() {
      calls.push('close')
    }
    request(method, args) {
      calls.push([method, args])
      if (args.name === 'rejected') throw Error('denied')
    }
  }
  const history = new History(() => '', Fake)
  const item = { id: 't', title: 'old', unread: true }
  history.entries.set('t', item)
  await history.rename('t', '  New title  ', '/workspace')
  assert.deepEqual(calls, [
    ['thread/name/set', { threadId: 't', name: 'New title' }],
    'close',
  ])
  assert.deepEqual(item, { id: 't', title: 'New title', unread: true })
  await assert.rejects(history.rename('t', 'rejected', '/workspace'), /denied/)
  assert.equal(item.title, 'New title')
  assert.equal(calls.at(-1), 'close')
  await assert.rejects(
    history.rename('t', '   ', '/workspace'),
    /cannot be empty/,
  )
})
