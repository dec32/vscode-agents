const test = require('node:test')
const assert = require('node:assert/strict')
const {
  sessionGroups,
  projectSession,
  recentProjects,
  projectRows,
} = require('../out/shared/sessionGroups')
const { activity } = require('../out/host/codex/activity')
const state = { key: 'tab', thread: 'old', cwd: '/a', title: 'old' }
const items = [
  { id: 'old', time: 1, status: 'done' },
  { id: 'live', time: 3, status: 'running' },
  { id: 'wait', time: 2, status: 'attention' },
]
test('selection never changes membership or ordering', () => {
  for (const thread of ['old', 'wait', 'live', null]) {
    const { active, recent } = sessionGroups({ ...state, thread }, { items })
    assert.deepEqual(
      active.map((t) => t.id),
      ['live'],
    )
    assert.deepEqual(
      recent.map((t) => t.id),
      ['wait', 'old'],
    )
    assert.deepEqual(
      [...active, ...recent].filter((t) => t.current).map((t) => t.id),
      thread ? [thread] : [],
    )
  }
})
test('neither a new chat nor an open history record counts as running', () => {
  assert.deepEqual(sessionGroups({ key: 'blank' }, { items: [] }), {
    active: [],
    recent: [],
  })
  assert.equal(sessionGroups(state, { items: [] }).active.length, 0)
})
test('native thread and turn states have distinct meanings', () => {
  assert.equal(activity({ type: 'active', activeFlags: [] }).status, 'running')
  for (const flag of ['waitingOnApproval', 'waitingOnUserInput'])
    assert.equal(
      activity(
        { type: 'active', activeFlags: [flag] },
        { status: 'inProgress' },
      ).status,
      'attention',
    )
  assert.equal(activity({ type: 'systemError' }).status, 'failed')
  for (const [turn, expected] of Object.entries({
    completed: 'done',
    failed: 'failed',
    interrupted: 'interrupted',
    inProgress: 'running',
  })) {
    assert.equal(
      activity({ type: 'notLoaded' }, { status: turn }).status,
      expected,
    )
  }
  assert.deepEqual(activity({ type: 'notLoaded' }), {})
})
test('local status takes precedence over stale history, including on completion', () => {
  const tasks = [
    { key: 'tab', id: 'old', time: 4, status: 'running' },
    { key: 'second', id: 'live', status: 'done', time: 5 },
  ]
  const { active, recent } = sessionGroups({ ...state, tasks }, { items })
  assert.deepEqual(
    active.map((t) => t.id),
    ['old'],
  )
  assert.deepEqual(
    recent.map((t) => t.id),
    ['live', 'wait'],
  )
  assert.equal(recent[0].status, 'done')
})
test('parallel tasks can start without a thread id', () => {
  const { active } = sessionGroups(
    {
      key: 'one',
      tasks: [
        { key: 'one', status: 'running' },
        { key: 'two', status: 'running' },
      ],
    },
    { items: [] },
  )
  assert.deepEqual(
    active.map((t) => t.key),
    ['one', 'two'],
  )
})

test('project switch prioritizes pending action, then recency regardless of unread errors', () => {
  const items = [
    { id: 'done', time: 10, status: 'done', unread: true },
    { id: 'running', time: 9, status: 'running' },
    { id: 'failed', time: 8, status: 'failed', unread: true },
    { id: 'approval', time: 3, status: 'attention', waiting: true },
    { id: 'input', time: 4, status: 'attention', waiting: true },
  ].map((t) => ({ ...t, cwd: '/a' }))
  const tasks = [
    {
      key: 'other',
      cwd: '/b',
      time: 20,
      live: true,
      waiting: true,
      status: 'attention',
    },
    {
      key: 'local',
      cwd: '/a',
      time: 5,
      live: true,
      waiting: true,
      status: 'attention',
    },
  ]
  const pick = () => projectSession(sessionGroups({ tasks }, { items }), '/a')
  assert.equal(pick().key, 'local')
  tasks.pop()
  assert.equal(pick().id, 'input')
  items.splice(3)
  assert.equal(pick().id, 'done')
  items[2].unread = false
  assert.equal(pick().id, 'done')
  items[1].time = 11
  assert.equal(pick().id, 'running')
  items.length = 0
  assert.equal(pick(), undefined)
})

test('project ID wins over path, multiple roots merge, workspace folders and other remain distinct', () => {
  const projects = [
    { id: 'p', name: 'Product', roots: ['/front', '/back'] },
    { id: 'q', name: 'Docs', roots: ['/docs'] },
  ]
  const recent = [
    { id: 'misc', cwd: '/tmp/x' },
    { id: 'explicit', cwd: '/front', projectId: 'q' },
    { id: 'local', cwd: '/notes' },
    { id: 'outside', cwd: '/tmp/y' },
    { id: 'old', cwd: '/back' },
    { id: 'front', cwd: '/front' },
    { id: 'remote', cwd: '/unknown', projectId: 'p' },
  ]
  const groups = recentProjects(recent, ['/back', '/notes'], projects)
  assert.deepEqual(
    groups.map((g) => [g.key, g.items.map((t) => t.id)]),
    [
      ['project:p', ['old', 'front', 'remote']],
      ['project:q', ['explicit']],
      ['folder:/notes', ['local']],
      ['other', ['misc', 'outside']],
    ],
  )
  assert.equal(groups[0].name, 'Product')
  assert.equal(groups[0].pinned, true)
  assert.equal(groups[0].items[2].cwd, '/unknown')
})

test('workspace pin is independent of the selected thread and its project', () => {
  const items = [
    { id: 'first', cwd: '/first', time: 1 },
    { id: 'second', cwd: '/second', time: 3 },
    { id: 'external', cwd: '/external', time: 2 },
  ]
  for (const roots of [['/first'], ['/first', '/second']]) {
    for (const { cwd, id } of items) {
      const { recent } = sessionGroups({ roots, cwd, thread: id }, { items })
      const groups = recentProjects(recent, roots)
      assert.equal(groups[0].key, 'folder:/first')
      assert.equal(groups.at(-1).key, 'other')
      assert.equal(groups.length, roots.length + 1)
    }
  }
})

test('only unread results go to active, with a project count and at most five preview rows', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    cwd: '/dir',
    time: 10 - i,
    unread: i === 2 || i === 6,
    status: 'done',
  }))
  const { active, recent } = sessionGroups({ thread: '9' }, { items })
  assert.deepEqual(
    active.map((t) => t.id),
    ['2', '6'],
  )
  const [group] = recentProjects(recent, ['/dir'], [], active)
  assert.equal(group.unread.length, 2)
  assert.equal(group.items.length, 8)
  assert.deepEqual(
    projectRows(group.items, false).map((t) => t.id),
    ['0', '1', '3', '4', '9'],
  )
  assert.equal(projectRows(group.items, true).length, 8)
})

test('a saved project ID survives a live task merge and resolves a multi-root badge', () => {
  const { active, recent } = sessionGroups(
    {
      tasks: [
        { key: 'a', id: 'task', cwd: '/temp', unread: true, status: 'done' },
      ],
    },
    {
      items: [
        { id: 'task', cwd: '/temp', projectId: 'p' },
        { id: 'old', cwd: '/other', status: 'done' },
      ],
    },
  )
  const groups = recentProjects(
    recent,
    [],
    [{ id: 'p', name: 'Repo', roots: ['/other'] }],
    active,
  )
  assert.equal(groups.length, 1)
  assert.equal(groups[0].unread[0].key, 'a')
  assert.equal(groups[0].items[0].id, 'old')
})

test('external folders, stale attention labels, failures and conflicts never trigger an action badge', () => {
  const cwd = '/outside'
  const tasks = [
    { id: 'locked', live: true, status: 'failed', reason: '会话被占用' },
    { id: 'legacy', live: true, status: 'attention', reason: '工作区外' },
    { id: 'failed', ...activity(null, { status: 'failed' }) },
    { id: 'stopped', ...activity(null, { status: 'interrupted' }) },
    { id: 'error', ...activity({ type: 'systemError' }) },
  ].map((t) => ({ ...t, cwd, unread: true }))
  const { active, recent } = sessionGroups(
    { tasks, roots: ['/workspace'] },
    { items: [] },
  )
  assert.equal(active.length, tasks.length)
  assert.equal(recent.length, 0)
  assert.ok(active.every((t) => t.unread && !t.waiting))
})
