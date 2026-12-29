const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')

test('packaged entry and Webview handshake work without a configured CLI', async (t) => {
  const root = path.resolve(__dirname, '..')
  const opened = []
  let provider
  const disposable = { dispose() {} }
  const vscode = {
    env: {
      language: 'zh-cn',
      openExternal: async (url) => {
        opened.push(url)
        return true
      },
    },
    Position: class {
      constructor(line, character) {
        this.line = line
        this.character = character
      }
    },
    Range: class {
      constructor(start, end) {
        this.start = start
        this.end = end
      }
    },
    commands: { registerCommand: () => disposable },
    window: {
      showTextDocument: async (doc, options) =>
        opened.push([doc.fileName, options.selection.start.line]),
      registerWebviewViewProvider(id, value) {
        provider = value
        return disposable
      },
    },
    workspace: {
      openTextDocument: async (fileName) => ({
        fileName,
        validatePosition: (p) => p,
      }),
      workspaceFolders: [{ name: 'Project', uri: { fsPath: root } }],
      getConfiguration: () => ({ get: () => 'invalid-relative-path' }),
      onDidChangeWorkspaceFolders: () => disposable,
    },
    Uri: {
      joinPath: path.join,
      parse: (value) => value,
      file: (value) => value,
    },
    ExtensionMode: { Test: 3 },
  }
  const load = Module._load
  t.mock.method(Module, '_load', function (id, ...args) {
    return id === 'vscode' ? vscode : load.call(this, id, ...args)
  })
  const { activate } = require(
    path.resolve(root, require('../package.json').main),
  )
  const ctx = {
    extensionMode: 3,
    extensionUri: root,
    extensionPath: root,
    subscriptions: [],
    workspaceState: { get: (_key, fallback) => fallback, update() {} },
  }
  t.after(() => ctx.subscriptions.forEach((d) => d.dispose()))
  const host = await activate(ctx)
  const sent = []
  let receive
  const webview = {
    postMessage: (m) => sent.push(m),
    onDidReceiveMessage: (fn) => (receive = fn),
    asWebviewUri: (dir) => dir,
    cspSource: 'vscode-resource:',
  }
  provider.resolveWebviewView({
    webview,
    onDidChangeVisibility() {},
    onDidDispose() {},
  })
  assert.match(webview.html, /lang="zh-CN"/)
  assert.doesNotMatch(webview.html, /@base|@nonce|@source|unsafe-eval/)
  for (const [, file] of webview.html.matchAll(/(?:href|src)="([^"]+)"/g))
    assert.ok(fs.statSync(file).size > 0)
  await receive({ action: 'ready' })
  assert.equal(sent[0].type, 'snapshot')
  assert.equal(sent[0].state.cwd, root)
  assert.ok(sent.some((e) => e.type === 'history' && e.sessions.message))
  for (const href of [
    'https://example.org/docs',
    'src/host/editor.ts#L8',
    'command:bad',
  ])
    await receive({ action: 'openLink', href, key: host.pool.current.key })
  assert.deepEqual(opened, [
    'https://example.org/docs',
    [path.join(root, 'src/host/editor.ts'), 7],
  ])
  await receive({ action: 'new', key: host.pool.current.key })
  assert.equal(sent.at(-1).rowsFrom, 0)
  assert.notEqual(sent.at(-1).state.key, sent[0].state.key)
})
