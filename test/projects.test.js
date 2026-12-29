const test = require('node:test')
const assert = require('node:assert/strict')
const { setLanguage } = require('../out/shared/i18n')
setLanguage('zh-CN')
const { groupProjects, Projects } = require('../out/host/codex/projects')
const folders = [
  { cwd: '/repo', name: 'main' },
  { cwd: '/repo/api', name: 'API' },
  { cwd: '/notes', name: '笔记' },
  { cwd: '/weekly', name: '周报' },
]
const native = [
  { name: 'Primary', id: 'one', roots: [{ path: '/repo' }] },
  { name: 'weekly', id: 'two', roots: [{ path: '/weekly' }] },
  { name: 'extra', id: 'three', roots: [{ path: '/external' }] },
]
test('workspace roots are not automatically Codex projects', () => {
  const g = groupProjects(
    folders,
    native,
    ['/repo', '/notes', '/recent'],
    new Set(['/notes']),
    '/repo',
  )
  const groups = Object.fromEntries(
    g.map((group) => [group.label, group.rows.map((r) => r.cwd)]),
  )
  assert.deepEqual(groups, {
    当前: ['/repo'],
    当前工作区: ['/notes', '/weekly'],
    最近使用: ['/recent'],
    其他工作区目录: ['/repo/api'],
    '其他 Codex 项目': ['/external'],
  })
  assert.equal(g[0].rows[0].projectId, 'one')
  assert.equal(g[1].rows[0].projectId, undefined)
  assert.equal(g[1].rows[0].name, '笔记')
})
test('project discovery also finds older sessions outside the recent page', async () => {
  class Transport {
    initialize() {}
    close() {}
    async request(method, args) {
      if (method === 'project/list') return { data: native }
      assert.equal(method, 'thread/list')
      return { data: args.cwd === '/notes' ? [{ cwd: '/notes' }] : [] }
    }
  }
  const projects = new Projects(() => '', Transport)
  const groups = await projects.list(folders, '/repo')
  assert.equal(groups[1].rows[0].name, '笔记')
  assert.equal(projects.find('/weekly').projectId, 'two')
  assert.equal(projects.find('/repo/api').projectId, undefined)
})
