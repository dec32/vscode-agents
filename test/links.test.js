const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { linkKind } = require('../out/shared/links')
const { fileTarget } = require('../out/host/links')

test('file links resolve in the session directory and support Codex and GitHub line anchors', () => {
  const root = process.cwd()
  const file = path.join(root, 'src', 'two words.ts')
  for (const href of [
    'src/two%20words.ts#L12C4',
    'src/two%20words.ts:12:4',
    pathToFileURL(file).href + '#L12C4',
  ])
    assert.deepEqual(fileTarget(href, root), {
      path: file,
      line: 11,
      column: 3,
    })
  assert.equal(fileTarget('./a.ts#L18-L21', root).line, 17)
  assert.equal(fileTarget('README.md:42', root).line, 41)
})
test('only supported web and local targets can leave the Webview', () => {
  for (const href of [
    'command:workbench.action.reloadWindow',
    'vscode://ext/run',
    'javascript:alert(1)',
    'data:text/html,abc',
    '//example.com/x',
    'file://server/share',
    'https://',
    'https:\n//example.org',
  ])
    assert.equal(linkKind(href), undefined)
  assert.equal(linkKind('https://example.com/?q=x'), 'external')
  assert.equal(linkKind('http://localhost:3000/path'), 'external')
})
