const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const bundle = fs.readFileSync(
  path.join(__dirname, '../media/build/app.js'),
  'utf8',
)
const flush = () => new Promise((resolve) => setImmediate(resolve))
const initial = {
  key: '1',
  thread: 'one',
  title: 'First',
  time: 10,
  cwd: '/a',
  roots: ['/a', '/b'],
  folders: [
    { cwd: '/a', name: 'Alpha' },
    { cwd: '/b', name: 'Beta' },
  ],
  rows: [],
  tasks: [],
  activity: {},
  requests: [],
  attachments: [],
  queue: [],
  status: '',
  policy: '',
  busy: false,
  canFork: false,
}

// Execute the production IIFE in an isolated DOM. Only VS Code and browser
// capabilities absent from jsdom are stubbed, never the Svelte components.
async function mount(t, language = 'zh-CN') {
  const dom = new JSDOM('<!doctype html><body></body>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  })
  t.after(() => dom.window.close())
  const w = dom.window
  const messages = []
  let saved = {}
  w.acquireVsCodeApi = () => ({
    getState: () => saved,
    setState: (s) => (saved = s),
    postMessage: (message) => messages.push(structuredClone(message)),
  })
  w.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  w.Element.prototype.scrollIntoView = () => {}
  w.HTMLElement.prototype.showPopover = function () {
    this.setAttribute('data-open', '')
  }
  w.HTMLElement.prototype.hidePopover = function () {
    this.removeAttribute('data-open')
  }
  const $ = (s) => w.document.querySelector(s)
  const all = (s) => Array.from(w.document.querySelectorAll(s))
  const post = async (data) => {
    w.dispatchEvent(new w.MessageEvent('message', { data }))
    await flush()
  }
  const snapshot = (patch) =>
    post({ type: 'snapshot', state: { ...initial, ...patch } })
  const input = async (selector, value) => {
    const el = $(selector)
    el.value = value
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await flush()
  }
  const key = async (key, options = {}) => {
    $('#prompt').dispatchEvent(
      new w.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...options,
      }),
    )
    await flush()
  }
  w.document.documentElement.lang = language
  w.eval(bundle)
  assert.equal(messages.at(-1).action, 'ready')
  await snapshot({})
  return { w, $, all, post, snapshot, input, key, messages }
}

test('composer sends, queues, edits and preserves other session drafts', async (t) => {
  const { $, post, snapshot, input, key, messages } = await mount(t)
  await snapshot({ busy: true, queue: [{ id: 'q', title: 'later' }] })
  await input('#prompt', 'now')
  await key('Enter')
  assert.equal(messages.at(-1).enqueue, false)
  assert.equal(messages.at(-1).text, 'now')
  await input('#prompt', 'later')
  await key('Enter', { metaKey: true })
  assert.equal(messages.at(-1).enqueue, true)
  const count = messages.length
  await input('#prompt', 'draft')
  await key('Enter', { shiftKey: true })
  assert.equal(messages.length, count)
  $('.queued button').click()
  assert.equal(messages.at(-1).action, 'editQueue')
  await post({
    type: 'editQueued',
    draft: { key: '1', thread: 'one', model: '', effort: '', text: 'later' },
  })
  assert.equal($('#prompt').value, 'draft\n\nlater')
  $('.queued button:last-child').click()
  assert.equal(messages.at(-1).action, 'cancelQueue')
  await snapshot({ key: '2', thread: 'two', cwd: '/b' })
  assert.equal($('#prompt').value, '')
  await snapshot({})
  assert.equal($('#prompt').value, 'draft\n\nlater')
})

test('sidebar groups by project, preserves folders, removes read results and limits previews', async (t) => {
  const { $, all, post, snapshot, messages } = await mount(t)
  await post({
    type: 'projects',
    projects: [],
    projectCwd: '/a',
    nativeProjects: [
      { id: 'a', name: 'Product', roots: ['/a', '/ui'] },
      { id: 'b', name: 'Notes', roots: ['/b'] },
    ],
    moreProjects: false,
  })
  const items = Array.from({ length: 9 }, (_, i) => ({
    id: String(i),
    title: 'Item ' + i,
    cwd: '/b',
    time: 200 - i,
    status: 'done',
  }))
  items.push(
    { id: 'one', title: 'First', cwd: '/ui', time: 1, status: 'done' },
    { id: 'other', title: 'Other', cwd: '/temp', time: 10, status: 'done' },
  )
  const history = () =>
    post({
      type: 'history',
      sessions: {
        cwd: '/a',
        items: structuredClone(items),
        search: '',
        message: '',
        more: false,
      },
    })
  await history()
  assert.deepEqual(
    all('.projectGroup summary span').map((n) => n.textContent),
    ['Product', 'Notes', '其他会话'],
  )
  const folder = all('details')[1]
  assert.equal(folder.open, false)
  items[0].unread = true
  await history()
  assert.equal(folder.open, true)
  assert.equal(folder.querySelectorAll('.thread').length, 5)
  assert.equal($('.unreadCount').textContent, '1')
  $('.recentGroup .unread').click()
  assert.equal(messages.at(-1).action, 'load')
  assert.equal(messages.at(-1).id, '0')
  items[0].unread = false
  await history()
  await snapshot({ key: '2', cwd: '/b', thread: '0' })
  assert.equal($('.unreadCount'), null)
  assert.equal($('.unread'), null)
  assert.equal(all('details')[1], folder)
  assert.equal(folder.open, true)
  folder.querySelector(':scope > button:last-child').click()
  await flush()
  assert.equal(folder.querySelectorAll('.thread').length, 9)
})

test('approval and question fields survive streaming and send only explicit answers', async (t) => {
  const { w, $, input, snapshot, messages } = await mount(t)
  const requests = [
    { id: 1, text: 'command' },
    {
      id: 2,
      questions: [
        {
          id: 'a',
          question: 'Pick',
          options: [{ label: 'one' }, { label: 'two' }],
        },
        { id: 'b', question: 'Why?' },
      ],
    },
  ]
  await snapshot({ requests, busy: true })
  const choice = $('.questions select')
  choice.value = '1'
  choice.dispatchEvent(new w.Event('change', { bubbles: true }))
  await input('.questions input', 'reason')
  await snapshot({
    requests: structuredClone(requests),
    rows: [{ kind: 'agent', text: 'working' }],
  })
  assert.equal($('.questions select'), choice)
  assert.equal(choice.value, '1')
  assert.equal($('.questions input').value, 'reason')
  assert.equal(messages.length, 1)
  $('.questions button:last-child').click()
  assert.deepEqual(messages.at(-1).values, ['two', 'reason'])
  $('#requests section:first-child button:last-child').click()
  assert.equal(messages.at(-1).allow, true)
})

test('streaming preserves tool expansion, escapes HTML and copies original code and reply', async (t) => {
  const { $, all, snapshot, messages } = await mount(t)
  const code = 'const x = 1\n'
  const rows = [
    { kind: 'tool', id: 't', title: 'tool', text: 'log' },
    {
      kind: 'agent',
      id: 'r',
      text: '<img src=x onerror=alert(1)>\n\n```ts\n' + code + '```',
    },
  ]
  await snapshot({ rows })
  const tool = $('article details')
  tool.open = true
  await snapshot({
    rows: [
      { ...rows[0], text: 'new' },
      { ...rows[1], text: rows[1].text + '\n\nOK' },
    ],
  })
  assert.equal($('article details'), tool)
  assert.equal(tool.open, true)
  assert.equal($('article img'), null)
  assert.equal(all('.reply .label').length, 1)
  $('.reply .copy').click()
  assert.equal(messages.at(-1).text, code)
  $('.reply .label button:last-child').click()
  assert.equal(messages.at(-1).action, 'insert')
  $('.agent .messageActions .copy').click()
  assert.equal(messages.at(-1).text, rows[1].text + '\n\nOK')
})

test('project changes from the composer keep unsent text and never auto-load over it', async (t) => {
  const { $, post, snapshot, input, messages } = await mount(t)
  await snapshot({ thread: undefined })
  await input('#prompt', 'keep me')
  $('#workspacePicker').click()
  await flush()
  await input('#projectSearch', 'Beta')
  $('.projectOption').click()
  assert.equal(messages.at(-1).cwd, '/b')
  assert.equal(messages.at(-1).composer, true)
  await snapshot({ thread: undefined, cwd: '/b' })
  await post({
    type: 'history',
    sessions: {
      cwd: '/b',
      autoSelectKey: '1',
      items: [{ id: 'other', cwd: '/b', title: 'Old' }],
      search: '',
      more: false,
    },
  })
  assert.equal($('#prompt').value, 'keep me')
  assert.equal($('#workspaceName').textContent, 'Beta')
  assert.ok(!messages.some((m) => m.action === 'autoSelect'))
})

test('incremental row updates keep prior messages and request a resync on gaps', async (t) => {
  const { $, post, snapshot, messages } = await mount(t)
  await snapshot({ rows: [{ kind: 'user', text: 'question' }] })
  const first = $('.user')
  await post({
    type: 'snapshot',
    rowsFrom: 1,
    state: { ...initial, rows: [{ kind: 'agent', text: 'answer' }] },
  })
  assert.equal($('.user'), first)
  assert.equal($('.agent p').textContent, 'answer')
  await post({ type: 'snapshot', rowsFrom: 5, state: { ...initial, rows: [] } })
  assert.equal(messages.at(-1).action, 'ready')
})

test('model selection and keyboard mentions survive unrelated snapshots', async (t) => {
  const { w, $, post, snapshot, input, key, messages } = await mount(t)
  await post({
    type: 'catalog',
    catalog: {
      models: [
        { id: 'm', label: 'Model', efforts: ['low', 'high'], effort: 'low' },
      ],
    },
  })
  const change = async (selector, value) => {
    $(selector).value = value
    $(selector).dispatchEvent(new w.Event('change', { bubbles: true }))
    await flush()
  }
  await change('#model', 'm')
  await change('#effort', 'high')
  await snapshot({ busy: true })
  await input('#prompt', 'read @doc')
  await post({ type: 'choices', query: 'doc', key: '1', choices: ['doc.md'] })
  await key('Enter')
  assert.equal(messages.at(-1).action, 'pick')
  await key('Enter')
  assert.equal(messages.at(-1).model, 'm')
  assert.equal(messages.at(-1).effort, 'high')
  assert.equal(messages.at(-1).text, 'read')
})

test('recent keeps a read thread in front of ordinary history without a warning icon', async (t) => {
  const { all, post, snapshot, $ } = await mount(t)
  const items = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    time: 100 - i,
    title: 'T' + i,
    cwd: '/a',
    status: 'done',
  }))
  items[11].unread = true
  items[10].status = 'running'
  items[9].status = 'attention'
  items[9].waiting = true
  const history = () =>
    post({
      type: 'history',
      sessions: {
        cwd: '/a',
        items: structuredClone(items),
        search: '',
        message: '',
        more: false,
      },
    })
  await history()
  assert.deepEqual(
    all('#sessions > section > .sectionLabel').map((n) => n.textContent),
    ['最近', '项目'],
  )
  const top = () => all('.recentGroup .thread span').map((n) => n.textContent)
  assert.deepEqual(top().slice(0, 3), ['T9', 'T10', 'T11'])
  $('.recentGroup .unread').click()
  await snapshot({ thread: '11', key: '2', visited: ['11', '7'] })
  items[11].unread = false
  await history()
  assert.deepEqual(top(), ['T9', 'T10', 'T11', 'T7', 'T0', 'T1', 'T2'])
  assert.equal(all('.recentGroup .activity').length, 2)
  assert.equal($('.recentGroup .unread'), null)
  const before = top()
  const buttons = all('.recentGroup .thread')
  buttons[3].click()
  await snapshot({ thread: '7', key: '3', visited: ['7', '11'] })
  assert.deepEqual(top(), before)
  assert.equal($('.recentGroup [aria-current=true]'), buttons[3])
  await history()
  assert.deepEqual(top(), before)
  buttons[6].click()
  await snapshot({ thread: '2', key: '4', visited: ['2', '7', '11'] })
  assert.deepEqual(top(), before)
  assert.equal($('.recentGroup [aria-current=true]'), buttons[6])
  items[1].status = 'running'
  await history()
  assert.deepEqual(top().slice(0, 3), ['T9', 'T1', 'T10'])
})

test('agent Markdown and plain URLs open via the host, code and command links stay inert', async (t) => {
  const { all, post, snapshot, messages } = await mount(t)
  const text =
    '[**Docs**](https://example.org/a?x=1&y=2) https://example.com/path\n\n[Source](src/main.ts#L8) [Local](file:///tmp/a.md) [Forbidden](command:bad) [JS](javascript:alert(1)) `https://example.net`'
  await snapshot({ rows: [{ kind: 'agent', text }] })
  const links = all('.reply a')
  assert.equal(links.length, 4)
  for (const link of links) {
    ;(link.firstElementChild || link).click()
    assert.equal(messages.at(-1).action, 'openLink')
    assert.equal(messages.at(-1).href, link.getAttribute('href'))
  }
  assert.equal(messages.filter((m) => m.action === 'openLink').length, 4)
})

test('only user text preserves line breaks, not whitespace around attachments', async (t) => {
  const { w, $, snapshot, messages } = await mount(t)
  const style = w.document.createElement('style')
  style.textContent = fs.readFileSync(
    path.join(__dirname, '../media/build/app.css'),
    'utf8',
  )
  w.document.head.append(style)
  for (const text of [
    '单行消息',
    '第一行\n\n第三行',
    '正文\n\n[附件 a.txt]\n内容\n[/附件]',
  ]) {
    await snapshot({ rows: [{ kind: 'user', text }] })
    assert.notEqual(w.getComputedStyle($('.bubble')).whiteSpace, 'pre-wrap')
    const body = $('.bubble > div')
    assert.equal(w.getComputedStyle(body).whiteSpace, 'pre-wrap')
    assert.equal(body.textContent, text.split('\n\n[附件 ')[0])
    $('.user .copy').click()
    assert.equal(messages.at(-1).text, text)
  }
  assert.equal($('.bubble summary').textContent, 'a.txt')
})

test('rename by pencil or F2 targets the same thread without opening it', async (t) => {
  const { $, all, w, messages, post } = await mount(t)
  const items = [{ id: 't', title: 'Old', cwd: '/a', status: 'done', time: 20 }]
  const publish = () =>
    post({
      type: 'history',
      sessions: {
        cwd: '/a',
        items: structuredClone(items),
        search: '',
        more: false,
        message: '',
      },
    })
  await publish()
  const start = messages.length
  $('.recentGroup [aria-label="重命名会话 · Old"]').click()
  $('.projectGroup .thread').dispatchEvent(
    new w.KeyboardEvent('keydown', { key: 'F2', bubbles: true }),
  )
  assert.deepEqual(
    messages.slice(start).map((m) => [m.action, m.id]),
    [
      ['rename', 't'],
      ['rename', 't'],
    ],
  )
  items[0].title = 'New'
  await publish()
  assert.equal(
    all('.thread span').filter((el) => el.textContent === 'New').length,
    2,
  )
})

test('English Webview translates controls and preserves Chinese content and legacy attachments', async (t) => {
  const { $, all, snapshot } = await mount(t, 'en-US')
  await snapshot({
    rows: [
      { kind: 'user', text: '原文\n\n[附件 notes.md]\nhello\n[/附件]' },
      { kind: 'agent', text: '回复原文' },
    ],
    requests: [{ id: 1, text: '内容' }],
    queue: [{ id: 'job', title: '下一条' }],
    busy: true,
  })
  assert.deepEqual(
    all('#sessions > section > .sectionLabel').map((n) => n.textContent),
    ['Recent', 'Projects'],
  )
  assert.equal($('#prompt').placeholder, 'Type a message…')
  assert.equal($('#stop').title, 'Stop and clear queue')
  assert.equal($('.queued button').textContent.trim(), 'Edit')
  assert.equal($('#requests button').textContent.trim(), 'Deny')
  assert.equal($('.messageText').textContent, '原文')
  assert.equal($('.bubble summary').textContent, 'notes.md')
  assert.equal($('.agent p').textContent, '回复原文')
  assert.equal($('#search').placeholder, 'Search sessions')
})

test('Chinese Webview renders English attachment history without changing its contents', async (t) => {
  const { $, snapshot } = await mount(t, 'zh-CN')
  await snapshot({
    rows: [
      {
        kind: 'user',
        text: 'Hello\n\n[Attachment file.ts]\nHi\n[/Attachment]',
      },
    ],
  })
  assert.equal($('.messageText').textContent, 'Hello')
  assert.equal($('.bubble summary').textContent, 'file.ts')
  assert.equal($('#prompt').placeholder, '输入消息…')
})

test('splitter keeps a wide drag target and resizes from the pointer grab position', async (t) => {
  const { w, $ } = await mount(t)
  const splitter = $('#split')
  const style = w.document.createElement('style')
  style.textContent = fs.readFileSync(
    path.join(__dirname, '../media/build/app.css'),
    'utf8',
  )
  w.document.head.append(style)
  assert.equal(w.getComputedStyle(splitter).marginInline, '-2px')
  // jsdom cannot resolve CSS variables inside a border shorthand.
  const boundary = Array.from(style.sheet.cssRules).find(
    (rule) =>
      rule.selectorText &&
      $('.projectGroup').matches(rule.selectorText) &&
      rule.style.getPropertyValue('border-top'),
  )
  assert.equal(
    boundary.style.getPropertyValue('border-top'),
    '1px solid var(--separator)',
  )
  splitter.getBoundingClientRect = () => ({ right: w.innerWidth - 198 })
  splitter.setPointerCapture = () => {}
  splitter.hasPointerCapture = () => true
  const pointer = (type, clientX) =>
    splitter.dispatchEvent(new w.MouseEvent(type, { clientX, bubbles: true }))
  pointer('pointerdown', w.innerWidth - 202)
  pointer('pointermove', w.innerWidth - 202)
  await flush()
  assert.equal(
    w.document.body.style.getPropertyValue('--history-width'),
    '200px',
  )
  pointer('pointermove', w.innerWidth - 222)
  await flush()
  assert.equal(
    w.document.body.style.getPropertyValue('--history-width'),
    '220px',
  )
  splitter.dispatchEvent(
    new w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
  )
  await flush()
  assert.equal(
    w.document.body.style.getPropertyValue('--history-width'),
    '212px',
  )
})
