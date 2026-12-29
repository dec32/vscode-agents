import { ui } from '../../shared/i18n'
import { randomUUID } from 'node:crypto'
import { activity } from './activity'
import { Client, approval } from './client'
import { row } from './rows'
import type { Activity, Row, Thread, RequestId } from '../../shared/protocol'
import type { ServerMessage, Interaction } from './protocol'
import { errorText } from '../errors'
import type { Prompt, SessionState } from '../types'

const userInput = 'item/tool/requestUserInput'
type Queued = Prompt & { id: string }
export class Session {
  client: Client | null = null
  blocked: Prompt | null = null
  thread?: string
  cwd?: string
  projectId?: string
  rows: Row[] = []
  queue: Queued[] = []
  immediate: Prompt[] = []
  requests = new Map<RequestId, { method: string; params: Interaction }>()
  policy = ''
  activity: Activity = {}
  status = ''
  turn?: string
  stopping = false
  never = false
  constructor(
    protected bin: () => string,
    protected update: (state: SessionState) => void,
    private Transport = Client,
  ) {}
  get busy() {
    return !!this.client
  }
  get workerId(): string | undefined {
    return undefined
  }
  dispose() {
    this.client?.close()
  }
  reset(thread?: string, cwd?: string) {
    this.client?.close()
    this.client = null
    this.blocked = null
    this.thread = thread
    this.cwd = cwd
    this.rows = []
    this.queue = []
    this.immediate = []
    this.requests = new Map()
    this.policy = ''
    this.activity = {}
    this.status = ''
    this.turn = undefined
    this.stopping = false
    this.changed()
  }
  changed() {
    this.update(this.snapshot())
  }
  snapshot(): SessionState {
    return {
      rows: this.rows,
      activity: this.activity,
      queue: this.queue.map(({ id, title }) => ({ id, title })),
      status: this.status,
      policy: this.policy,
      requests: [...this.requests].map(([id, m]) => ({
        id,
        ...(m.method === userInput
          ? { questions: m.params.questions! }
          : { text: JSON.stringify(m.params, null, 2) }),
      })),
      busy: this.busy,
      canFork: !!this.blocked,
      cwd: this.cwd,
      thread: this.thread,
    }
  }
  note(text: string) {
    this.rows.push({ kind: 'note', text })
    this.changed()
  }
  send(prompt: Prompt): void | Promise<void> {
    if (!this.client) return this.run(prompt)
    if (prompt.enqueue) {
      this.queue.push({ ...prompt, id: randomUUID() })
      this.changed()
      return
    }
    if (this.stopping) return this.unsent(prompt, ui.stopping)
    if (!this.turn) {
      this.immediate.push(prompt)
      return
    }
    return this.steer(prompt)
  }
  takeQueued(id: string): Prompt | undefined | Promise<Prompt | undefined> {
    const index = this.queue.findIndex((q) => q.id === id)
    if (index < 0) return
    const [prompt] = this.queue.splice(index, 1)
    this.changed()
    return prompt
  }
  unsent(prompt: Prompt, reason: string) {
    this.note(ui.unsent + ' · ' + reason + '\n' + prompt.text)
  }
  async steer(prompt: Prompt) {
    const c = this.client
    const expectedTurnId = this.turn
    if (!c || !expectedTurnId) return this.unsent(prompt, ui.turnEnded)
    try {
      await c.request('turn/steer', {
        threadId: this.thread,
        expectedTurnId,
        input: [{ type: 'text', text: prompt.text, text_elements: [] }],
      })
      this.rows.push({
        kind: 'user',
        text: prompt.text,
        turnId: expectedTurnId,
      })
      this.changed()
    } catch (error) {
      this.unsent(prompt, errorText(error))
    }
  }
  flushImmediate() {
    for (const prompt of this.immediate.splice(0)) this.steer(prompt)
  }
  async read(entry: Thread, launchDir = this.cwd) {
    let c: Client | undefined
    try {
      this.status = ui.reading
      c = new this.Transport(
        this.bin(),
        launchDir,
        (msg) => {
          if (msg.id != null)
            c?.write({
              id: msg.id,
              error: { code: -32601, message: 'Read only' },
            })
        },
        () => {},
      )
      this.client = c
      this.changed()
      await c.initialize()
      const { thread } = await c.request('thread/read', {
        threadId: entry.id,
        includeTurns: true,
      })
      if (c !== this.client) return
      if (thread.id !== entry.id || thread.cwd !== entry.cwd)
        throw Error(ui.folderChanged)
      this.activity = activity(thread.status, thread.turns.at(-1))
      this.rows = thread.turns.flatMap((t) => [
        ...t.items
          .map(row)
          .filter((item) => item !== undefined)
          .map((item) => ({ ...item, turnId: t.id })),
        ...(t.error ? [{ kind: 'note' as const, text: t.error.message }] : []),
      ])
      this.finish(true)
    } catch (err) {
      if (!c || this.client === c) {
        this.thread = undefined
        this.finish(false, errorText(err))
      }
    }
  }
  fork() {
    if (this.client || !this.blocked) return
    return this.run(this.blocked, true)
  }
  async run(prompt: Prompt, fork = false) {
    this.blocked = null
    let c: Client | undefined
    try {
      this.activity = {}
      this.status = ui.connecting
      this.policy = ''
      if (!fork) this.rows.push({ kind: 'user', text: prompt.text })
      c = new this.Transport(
        this.bin(),
        this.cwd,
        (msg) => {
          if (this.client === c) this.event(msg)
        },
        (err) => {
          if (this.client === c) this.finish(false, errorText(err))
        },
      )
      this.client = c
      this.changed()
      const s = await c.connect(this.thread, fork, this.projectId)
      if (this.client !== c) return
      this.thread = s.thread.id
      this.never = s.approvalPolicy === 'never'
      this.policy = [
        prompt.model || s.model,
        prompt.effort || s.reasoningEffort,
        typeof s.approvalPolicy === 'string'
          ? s.approvalPolicy
          : JSON.stringify(s.approvalPolicy),
        s.sandbox?.type,
      ].join(' · ')
      this.status = ui.running
      this.changed()
      const r = await c.start(this.thread, prompt.text, prompt)
      if (this.client !== c) return
      this.turn = r.turn.id
      this.flushImmediate()
      this.activity = activity(null, { status: r.turn.status || 'inProgress' })
      this.changed()
    } catch (err) {
      if (c && this.client !== c) return
      if (
        !fork &&
        this.thread &&
        /already has an active writer/i.test(errorText(err))
      ) {
        this.blocked = prompt
        this.finish(false, ui.writerBusy)
      } else this.finish(false, errorText(err))
    }
  }
  event({ id, method, params: p }: ServerMessage) {
    if (!this.client) return
    if (id != null) {
      const msg = { method, params: p }
      if (approval(method, p, false)) {
        this.requests.set(id, msg)
        if (this.never || this.stopping || p.threadId !== this.thread)
          return this.answer(id, false)
        return this.changed()
      }
      if (method === userInput) {
        if (p.threadId !== this.thread || this.stopping || !p.questions?.length)
          return this.client.write({ id, result: { answers: {} } })
        this.requests.set(id, msg)
        return this.changed()
      }
      if (method === 'mcpServer/elicitation/request')
        this.client.write({ id, result: { action: 'decline', content: null } })
      else
        this.client.write({
          id,
          error: { code: -32601, message: 'Unsupported: ' + method },
        })
      this.note(ui.unsupported + ' · ' + method)
      return
    }
    if (p?.threadId && p.threadId !== this.thread) return
    if (method === 'serverRequest/resolved') this.resolveRequest(p.requestId)
    else if (method === 'thread/status/changed') {
      if (!this.turn) return
      if (p.status.type === 'idle') this.activity = {}
      else this.activity = activity(p.status)
    } else if (method === 'turn/started') {
      this.turn = p.turn.id
      this.flushImmediate()
      this.activity = activity(null, p.turn)
    } else if (method === 'turn/completed') {
      if (this.turn && p.turn.id !== this.turn) return
      this.activity = { ...activity(null, p.turn), turnId: p.turn.id }
      const ok = p.turn.status === 'completed' && !this.stopping
      return this.finish(
        ok,
        ok
          ? ''
          : p.turn.error?.message ||
              (this.stopping ? ui.stopped : p.turn.status),
      )
    } else if (method === 'item/started' || method === 'item/completed') {
      const r = row(p.item)
      if (!r || r.kind === 'user') return
      r.turnId = p.turnId || this.turn
      const index = this.rows.findIndex(
        (x) => x.id === r.id && x.turnId === r.turnId,
      )
      if (index >= 0) this.rows[index] = r
      else this.rows.push(r)
    } else if (
      method === 'item/agentMessage/delta' ||
      method === 'item/commandExecution/outputDelta' ||
      method === 'item/plan/delta'
    ) {
      const index = this.rows.findIndex(
        (x) => x.id === p.itemId && x.turnId === (p.turnId || this.turn),
      )
      const r = this.rows[index]
      if (r)
        this.rows[index] = {
          ...r,
          text: (r.text + p.delta).slice(r.kind === 'tool' ? -50000 : 0),
        }
    } else if (method === 'error') this.status = p.error?.message || ui.retrying
    else if (method === 'turn/diff/updated') {
      const key = 'patch-' + p.turnId
      const index = this.rows.findIndex((x) => x.id === key)
      const diff: Row = {
        id: key,
        kind: 'diff',
        title: ui.changes,
        text: p.diff,
      }
      if (index < 0) this.rows.push(diff)
      else this.rows[index] = diff
    } else return
    this.changed()
  }
  resolveRequest(id: RequestId) {
    if (
      this.requests.delete(id) &&
      !this.requests.size &&
      this.activity.waiting
    )
      this.activity = { status: 'running' }
  }
  answer(id: RequestId, allow: boolean, values?: string[]) {
    const m = this.requests.get(id)
    if (!m || !this.client) return
    let result
    if (m.method === userInput) {
      const answers = []
      if (values !== undefined) {
        if (!Array.isArray(values)) return
        for (const [i, q] of m.params.questions!.entries()) {
          const value = values[i]
          if (typeof value !== 'string' || !value.trim()) return
          if (
            q.options?.length &&
            !q.isOther &&
            !q.options.some((o) => o.label === value)
          )
            return
          answers.push([q.id, { answers: [value] }])
        }
      }
      result = { answers: Object.fromEntries(answers) }
    } else result = approval(m.method, m.params, allow && !this.never)
    this.resolveRequest(id)
    this.client.write({ id, result })
    this.changed()
  }
  stop() {
    this.queue = []
    const c = this.client
    if (!c || !this.turn || this.stopping) return this.finish(false, ui.stopped)
    this.stopping = true
    this.status = ui.stopping
    for (const id of this.requests.keys()) this.answer(id, false)
    this.changed()
    c.request('turn/interrupt', {
      threadId: this.thread,
      turnId: this.turn,
    }).catch(() => {
      if (this.client === c) this.finish(false, ui.stopped)
    })
    setTimeout(() => {
      if (this.client === c) this.finish(false, ui.stopped)
    }, 4000).unref()
  }
  finish(ok: boolean, message?: string) {
    const finishedTurn = this.turn
    const interrupted = this.stopping || this.activity.status === 'interrupted'
    this.client?.close()
    this.client = null
    this.requests.clear()
    this.status = ''
    this.turn = undefined
    this.stopping = false
    if (message) this.rows.push({ kind: 'note', text: message })
    if (!ok && this.queue.length) {
      this.rows.push({
        kind: 'note',
        text: ui.notRun + '\n' + this.queue.map((q) => q.text).join('\n'),
      })
      this.queue = []
    }
    if (!ok)
      this.activity = {
        status: interrupted ? 'interrupted' : 'failed',
        turnId: this.activity.turnId || finishedTurn,
        reason: this.blocked
          ? ui.inUse
          : this.activity.reason || message || ui.incomplete,
      }
    if (ok && this.immediate.length) return this.run(this.immediate.shift()!)
    for (const prompt of this.immediate.splice(0))
      this.unsent(prompt, message || ui.ended)
    if (this.queue.length) return this.run(this.queue.shift()!)
    this.changed()
  }
}
