const test = require('node:test')
const assert = require('node:assert/strict')
const i18n = require('../out/shared/i18n')
const { activity } = require('../out/host/codex/activity')

test('VS Code display language selects Simplified Chinese or falls back to English', () => {
  for (const tag of ['zh-cn', 'zh-CN', 'zh_Hans_CN', 'zh-sg', 'zh']) {
    assert.equal(i18n.resolveLanguage(tag), 'zh-CN')
  }
  for (const tag of ['en', 'en-US', 'fr', 'zh-tw', 'zh-Hant', undefined]) {
    assert.equal(i18n.resolveLanguage(tag), 'en')
  }
  const waiting = { type: 'active', activeFlags: ['waitingOnApproval'] }
  i18n.setLanguage('zh-cn')
  assert.equal(activity(waiting).reason, '等待审批')
  i18n.setLanguage('en')
  assert.equal(activity(waiting).reason, 'Waiting for approval')
})

test('manifest commands and settings resolve in both VS Code language bundles', () => {
  const manifest = require('../package.json')
  const keys = [...JSON.stringify(manifest).matchAll(/%([\w.]+)%/g)].map(
    (m) => m[1],
  )
  for (const bundle of [
    require('../package.nls.json'),
    require('../package.nls.zh-cn.json'),
  ]) {
    assert.deepEqual(Object.keys(bundle).sort(), [...keys].sort())
    for (const key of keys) assert.ok(bundle[key]?.trim())
  }
})
