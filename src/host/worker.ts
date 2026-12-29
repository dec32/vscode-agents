import { setLanguage, ui } from '../shared/i18n'
import { TranscriptStream } from '../shared/transcript'
import * as fs from 'node:fs'
import * as net from 'node:net'
import * as path from 'node:path'
import { Session } from './codex/session'
import type { SessionState } from './types'
import {
  endpoint,
  write,
  messages,
  type WorkerCommand,
  type WorkerInit,
  type WorkerHello,
} from './workerProtocol'

// The worker owns the session, including pending approvals and queued turns.
// Losing a window only detaches its view. A completed result can be collected
// even if the last event arrived in the middle of a reload.
function work({
  language,
  directory,
  id,
  token,
  bin,
  cwd,
  thread,
  projectId,
  rows,
  prompt,
  fork,
  title,
  time,
  queue,
  immediate,
}: WorkerInit) {
  setLanguage(language)
  const file = path.join(directory, id)
  const transcript = new TranscriptStream()
  let owner: net.Socket | null = null
  let state: SessionState
  let updateTimer: NodeJS.Timeout | undefined
  let expiry: NodeJS.Timeout | undefined
  let session: Session
  const server = net.createServer((socket) => {
    socket.on('error', () => socket.destroy())
    socket.setTimeout(5000, () => socket.destroy())
    socket.on('close', () => {
      if (owner === socket) owner = null
    })
    messages<WorkerCommand | WorkerHello>(socket, (m) => {
      if (owner !== socket) {
        if (!('token' in m) || m.token !== token) return socket.destroy()
        // A window reload may also switch the VS Code display language.
        const status = (['running', 'connecting', 'stopping'] as const).find(
          (key) => session.status === ui[key],
        )
        setLanguage(m.language)
        if (status) session.status = state.status = ui[status]
        socket.setTimeout(0)
        owner?.destroy()
        owner = socket
        transcript.reset()
        return publish()
      }
      if ('token' in m) return
      if (m.action === 'received' && !state.busy) return shutdown()
      if (!state.busy) return
      switch (m.action) {
        case 'send':
          session.send(m.prompt)
          break
        case 'stop':
          session.stop()
          break
        case 'answer':
          session.answer(m.id, m.allow, m.values)
          break
        case 'take':
          void Promise.resolve(session.takeQueued(m.id)).then((prompt) =>
            write(socket, { taken: m.id, prompt }),
          )
          break
        case 'note':
          session.note(m.text)
          break
      }
    })
  })
  function shutdown() {
    clearTimeout(expiry)
    clearTimeout(updateTimer)
    fs.rmSync(file, { force: true })
    server.close()
    owner?.end()
  }
  function publish() {
    clearTimeout(updateTimer)
    updateTimer = undefined
    if (owner && state)
      write(owner, {
        ...transcript.encode(state),
        title,
        time,
        projectId,
        blocked: session.blocked,
      })
  }
  server.listen(endpoint(id), () => {
    if (process.platform !== 'win32') fs.chmodSync(endpoint(id), 0o600)
    fs.writeFileSync(file, token, { mode: 0o600, flag: 'wx' })
    session = new Session(
      () => bin,
      (next) => {
        state = next
        if (!next.busy) {
          clearTimeout(expiry)
          expiry = setTimeout(shutdown, 120000)
          publish()
        } else if (!updateTimer) updateTimer = setTimeout(publish, 60)
      },
    )
    session.cwd = cwd
    session.thread = thread
    session.projectId = projectId
    session.rows = rows
    session.queue = queue
    session.immediate = immediate
    session.run(prompt, fork)
  })
}

if (require.main === module) {
  delete process.env.ELECTRON_RUN_AS_NODE
  let input = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    input += chunk
  })
  process.stdin.on('end', () => {
    work(JSON.parse(input))
    input = ''
  })
}
