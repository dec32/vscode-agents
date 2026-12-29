const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { Sessions } = require('../out/host/sessions')

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await sleep(25)
  }
  assert.fail('timed out: ' + check)
}

// Exercise the real detached worker, JSON protocol and reconnect path without
// invoking a model or requiring a signed-in account.
test(
  'window reload reconnects parallel agents, approvals, steering and queues',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-test-'))
    const directory = path.join(dir, 'running')
    const bin = path.join(dir, 'codex')
    fs.writeFileSync(
      bin,
      `#!/usr/bin/env node
const send = m => console.log(JSON.stringify(m))
const turn = { id: 'active', status: 'inProgress' }
const thread = { id: process.cwd() }
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { method, id, params, result } = JSON.parse(line)
  if (id == null) return
  if (result) {
    send({method:'turn/completed',params:{turn:{id:'active',status:'completed'}}})
    return
  }
  if (method === 'turn/start') {
    send({ id, result: { turn } })
    send({ id: 123, method: 'item/commandExecution/requestApproval', params:{threadId:thread.id} })
  } else if (method === 'turn/steer') {
    if (params.expectedTurnId !== turn.id || params.threadId !== thread.id) process.exit(2)
    send({id, result:{turnId:turn.id}})
  } else send({id,result:{thread,approvalPolicy:'on-request',sandbox:{type:'readOnly'}}})
})
`,
      { mode: 0o700 },
    )
    const create = () =>
      new Sessions(
        () => bin,
        () => {},
        () => {},
        undefined,
        directory,
      )
    const second = create()
    t.after(async () => {
      for (const slot of second.slots.values())
        if (slot.running) slot.session.stop()
      second.dispose()
      fs.rmSync(dir, { recursive: true, force: true })
    })
    // End the original host process without a graceful shutdown.
    const script = `
    require('./out/shared/i18n').setLanguage('zh-cn')
    const { Sessions } = require('./out/host/sessions')
    const assert = require('node:assert/strict')
    const [dir, directory, bin] = process.argv.slice(1)
    const first = new Sessions(()=>bin,()=>{},()=>{},undefined,directory)
    const sleep = require('node:timers/promises').setTimeout
    const until = ${until.toString()}
    ;(async()=>{
      const a = first.create(dir)
      const b = first.create(directory)
      await Promise.all([first.send(a,{text:'A',title:'A'}),first.send(b,{text:'B',title:'B'})])
      await until(()=>a.state.requests.length && b.state.requests.length)
      assert.equal(a.state.status,'运行中')
      await first.send(a,{text:'later',title:'later',enqueue:true,attachments:[{name:'memo',text:'copy'}]})
      await until(()=>a.state.queue.length === 1)
      process.stdout.write(a.session.workerId,()=>process.exit(0))
    })().catch(e=>{console.error(e);process.exit(1)})
  `
    const selected = require('node:child_process').execFileSync(
      process.execPath,
      ['-e', script, dir, directory, bin],
      { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 12000 },
    )
    second.create(dir)
    const restored = await second.restore(selected)
    assert.equal(restored.title, 'A')
    assert.equal(restored.state.status, 'Running')
    assert.equal(second.tasks().length, 2)
    assert.equal(restored.state.requests[0].id, 123)
    const id = restored.state.queue[0].id
    const queued = await restored.session.takeQueued(id)
    assert.equal(queued.text, 'later')
    assert.equal(queued.attachments[0].text, 'copy')
    assert.equal(await restored.session.takeQueued(id), undefined)
    await second.send(restored, { text: 'now', title: 'now' })
    await until(() => restored.state.rows.some((r) => r.text === 'now'))
    assert.equal(restored.state.queue.length, 0)
    restored.session.answer(123, true)
    await until(() => !restored.running)
    assert.equal(second.tasks().filter((t) => t.waiting).length, 1)
    const other = second.find(fs.realpathSync(directory))
    other.session.answer(123, false)
    await until(() => !other.running && fs.readdirSync(directory).length === 0)
  },
)
