import { ui, locale } from '../shared/i18n'
import { Session } from './codex/session'
import { restoreRows } from '../shared/transcript'
// One detached Node process per running conversation. Only the reconnect
// credential is stored in VS Code's workspace storage, never the transcript.
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as net from 'node:net'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import type { RequestId } from '../shared/protocol'
import type { Prompt } from './types'
import { errorText } from './errors'
import {
  endpoint,
  write,
  messages,
  type WorkerCommand,
  type WorkerInit,
  type WorkerReply,
} from './workerProtocol'

type Connection = {
  id: string
  socket: net.Socket
  pending: WorkerReply[]
  receive?: (message: WorkerReply) => void
}
type Link = {
  id: string
  socket?: net.Socket
  closed?: boolean
  outbox: WorkerCommand[]
  replies: Map<string, (prompt?: Prompt) => void>
  close(): void
}

function connect(id: string, token: string, starting = false) {
  return new Promise<Connection>((resolve, reject) => {
    const deadline = Date.now() + 6000
    function attempt() {
      let connected = false
      const socket = net.createConnection(endpoint(id))
      socket.on('error', (err) => {
        if (!connected) {
          if (starting && Date.now() < deadline) return setTimeout(attempt, 50)
          reject(err)
        }
      })
      socket.on('connect', () => {
        connected = true
        socket.setTimeout(5000, () => socket.destroy())
        socket.once('close', () => reject(Error(ui.workerClosed)))
        write(socket, { token, language: locale })
        const link: Connection = { id, socket, pending: [] }
        messages<WorkerReply>(socket, (m) => {
          if (!link.receive) {
            socket.setTimeout(0)
            link.pending.push(m)
            resolve(link)
          } else link.receive(m)
        })
      })
    }
    attempt()
  })
}

export async function reconnect(directory: string) {
  if (!fs.existsSync(directory)) return []
  const ids = fs
    .readdirSync(directory)
    .filter((id) => /^[a-f0-9-]{36}$/.test(id))
  const links = await Promise.all(
    ids.map(async (id) => {
      const file = path.join(directory, id)
      try {
        return await connect(id, fs.readFileSync(file, 'utf8'))
      } catch (err) {
        if (
          err instanceof Error &&
          'code' in err &&
          ['ENOENT', 'ECONNREFUSED'].includes(String(err.code))
        )
          fs.rmSync(file, { force: true })
      }
    }),
  )
  return links.filter((link) => link !== undefined)
}

export class BackgroundSession extends Session {
  directory?: string
  metadata!: () => { title: string; time: number }
  remote?: Link
  override get busy() {
    return !!this.remote || super.busy
  }
  override get workerId() {
    return this.remote?.id
  }
  override dispose() {
    this.remote?.close()
    super.dispose()
  }
  override async run(prompt: Prompt, fork = false) {
    const directory = this.directory
    if (!directory) return super.run(prompt, fork)
    try {
      const bin = this.bin()
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
      const id = randomUUID()
      const token = randomBytes(32).toString('hex')
      const child = spawn(
        process.execPath,
        [path.join(__dirname, 'worker.js')],
        {
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          detached: true,
          windowsHide: true,
          stdio: ['pipe', 'ignore', 'ignore'],
        },
      )
      const init: WorkerInit = {
        language: locale,
        directory,
        id,
        token,
        bin,
        cwd: this.cwd,
        thread: this.thread,
        projectId: this.projectId,
        rows: this.rows,
        prompt,
        fork,
        ...this.metadata(),
        queue: this.queue.splice(0),
        immediate: this.immediate.splice(0),
      }
      child.unref()
      const link = this.begin(id)
      const failed = (err: Error) => this.lost(link, err)
      child.once('exit', (code) => {
        if (!link.socket && !link.closed)
          failed(Error(ui.workerFailed + ' (' + code + ')'))
      })
      child.on('error', failed)
      child.stdin.on('error', failed)
      child.stdin.end(JSON.stringify(init))
      this.status = ui.connecting
      this.activity = {}
      this.blocked = null
      this.changed()
      return connect(id, token, true).then(
        (connected) => this.attach(connected, link),
        failed,
      )
    } catch (err) {
      this.finish(false, errorText(err))
    }
  }
  begin(id: string) {
    const link: Link = {
      id,
      outbox: [],
      replies: new Map(),
      close: () => {
        link.closed = true
        link.socket?.destroy()
        for (const resolve of link.replies.values()) resolve()
        link.replies.clear()
      },
    }
    this.remote = link
    return link
  }
  attach(connected: Connection, link = this.begin(connected.id)) {
    const { socket, pending } = connected
    if (link.closed) {
      socket.destroy()
      return
    }
    link.socket = socket
    socket.on('close', () => this.lost(link, Error(ui.workerLost)))
    connected.receive = (m) => {
      if (link.closed) return
      if ('taken' in m) {
        link.replies.get(m.taken)?.(m.prompt)
        link.replies.delete(m.taken)
        return
      }
      const s = {
        ...m.state,
        rows: restoreRows(this.rows, m.state.rows, m.rowsFrom),
      }
      this.rows = s.rows
      this.thread = s.thread
      this.projectId = m.projectId
      this.activity = s.activity
      this.status = s.status
      this.policy = s.policy
      this.blocked = m.blocked
      if (!s.busy) {
        this.remote = undefined
        socket.end(JSON.stringify({ action: 'received' }) + '\n')
        for (const resolve of link.replies.values()) resolve()
        link.closed = true
      }
      this.update(s)
    }
    for (const m of pending) connected.receive(m)
    for (const m of link.outbox) if (!link.closed) write(socket, m)
    link.outbox = []
    if (socket.destroyed) this.lost(link, Error(ui.workerInterrupted))
  }
  lost(link: Link, err: Error) {
    if (link.closed || link !== this.remote) return
    link.close()
    this.remote = undefined
    this.finish(false, errorText(err))
  }
  dispatch(m: WorkerCommand) {
    if (!this.remote) return
    if (this.remote.socket) write(this.remote.socket, m)
    else this.remote.outbox.push(m)
  }
  override send(prompt: Prompt) {
    if (!this.remote) return super.send(prompt)
    this.dispatch({ action: 'send', prompt })
  }
  override takeQueued(id: string) {
    if (!this.remote) return super.takeQueued(id)
    const link = this.remote
    return new Promise<Prompt | undefined>((resolve) => {
      if (link.replies.has(id)) return resolve(undefined)
      link.replies.set(id, resolve)
      this.dispatch({ action: 'take', id })
    })
  }
  override answer(id: RequestId, allow: boolean, values?: string[]) {
    if (!this.remote) return super.answer(id, allow, values)
    this.dispatch({ action: 'answer', id, allow, values })
  }
  override stop() {
    if (!this.remote) return super.stop()
    this.dispatch({ action: 'stop' })
  }
  override note(text: string) {
    if (!this.remote) return super.note(text)
    this.dispatch({ action: 'note', text })
  }
}
