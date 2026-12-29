import { ui } from '../../shared/i18n'
import type { Interaction, RpcResults, ServerMessage } from './protocol'
import { errorText } from '../errors'
import { isDeepStrictEqual } from 'node:util'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import * as path from 'node:path'
import * as fs from 'node:fs'
import * as os from 'node:os'

export function executable(custom?: string) {
  if (custom) {
    if (!path.isAbsolute(custom)) throw Error(ui.absolutePath)
    return custom
  }
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(os.homedir(), '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
  for (const dir of dirs.filter((d) => path.isAbsolute(d))) {
    const file = path.join(
      dir,
      process.platform === 'win32' ? 'codex.exe' : 'codex',
    )
    try {
      fs.accessSync(file, fs.constants.X_OK)
      return file
    } catch {}
  }
  throw Error(ui.missingCLI)
}

export class Client {
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >()
  private closed = false
  private proc: import('node:child_process').ChildProcessWithoutNullStreams
  seq = 0
  constructor(
    bin: string,
    readonly cwd: string | undefined,
    notify: (message: ServerMessage) => void,
    disconnect: (err: Error) => void,
  ) {
    this.proc = spawn(bin, ['app-server'], {
      cwd,
      windowsHide: true,
      stdio: 'pipe',
    })
    let diagnostic = ''
    this.proc.stderr.on('data', (chunk) => {
      diagnostic = (diagnostic + chunk).slice(-800)
    })
    const fail = (err: Error) => {
      if (this.closed) return
      this.close(err)
      disconnect(err)
    }
    this.proc.on('error', fail)
    this.proc.stdin.on('error', fail)
    this.proc.on('close', (code) =>
      fail(Error(ui.exited + ' (' + code + ') ' + diagnostic)),
    )
    createInterface({ input: this.proc.stdout }).on('line', (line) => {
      if (this.closed) return
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        return fail(Error(ui.invalidJSON))
      }
      if (msg.method) return notify(msg)
      const cb = this.pending.get(msg.id)
      if (!cb) return
      this.pending.delete(msg.id)
      if (msg.error) cb.reject(Error(msg.error.message))
      else cb.resolve(msg.result)
    })
  }
  write(data: unknown) {
    if (!this.closed) this.proc.stdin.write(JSON.stringify(data) + '\n')
  }
  request<K extends keyof RpcResults>(
    method: K,
    params: object,
  ): Promise<RpcResults[K]> {
    if (this.closed) return Promise.reject(Error(ui.closed))
    return new Promise((resolve, reject) => {
      const id = ++this.seq
      this.pending.set(id, {
        resolve: (value) => resolve(value as RpcResults[K]),
        reject,
      })
      this.write({ id, method, params })
    })
  }
  // A resumed thread can retain stale permissions. Resolve defaults in the same server.
  async initialize(experimental = false) {
    await this.request('initialize', {
      clientInfo: {
        name: 'relay_codex',
        title: 'Agents',
        version: require('../../../package.json').version,
      },
      ...(experimental ? { capabilities: { experimentalApi: true } } : {}),
    })
    this.write({ method: 'initialized', params: {} })
  }
  async latestTurn(threadId: string) {
    const { data } = await this.request('thread/turns/list', {
      threadId,
      limit: 1,
    })
    return data[0]
  }
  async connect(threadId?: string, fork = false, projectId?: string) {
    await this.initialize(!!projectId && !threadId)
    const cwd = this.cwd
    if (!threadId)
      return this.request('thread/start', {
        cwd,
        ...(projectId ? { projectId } : {}),
      })
    const defaults = await this.request('thread/start', {
      cwd,
      ephemeral: true,
    })
    const {
      approvalPolicy,
      approvalsReviewer,
      sandbox,
      activePermissionProfile,
    } = defaults
    const modes: Record<string, string> = {
      dangerFullAccess: 'danger-full-access',
      workspaceWrite: 'workspace-write',
      readOnly: 'read-only',
    }
    const args: Record<string, unknown> = {
      threadId,
      cwd,
      approvalPolicy,
      approvalsReviewer,
    }
    if (!activePermissionProfile && modes[sandbox.type])
      args.sandbox = modes[sandbox.type]
    let resumed
    for (let n = 0; ; n++) {
      try {
        resumed = await this.request(
          fork ? 'thread/fork' : 'thread/resume',
          args,
        )
        break
      } catch (err) {
        if (
          fork ||
          n >= 3 ||
          !/already has an active writer/i.test(errorText(err))
        )
          throw err
        await new Promise((resolve) => setTimeout(resolve, 250 * (n + 1)))
      }
    }
    for (const key of [
      'approvalPolicy',
      'approvalsReviewer',
      'sandbox',
      'activePermissionProfile',
    ] as const) {
      if (!isDeepStrictEqual(defaults[key], resumed[key]))
        throw Error(ui.permissions)
    }
    return resumed
  }
  start(
    threadId: string,
    text: string,
    { model, effort }: { model?: string; effort?: string } = {},
  ) {
    return this.request('turn/start', {
      threadId,
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
      input: [{ type: 'text', text, text_elements: [] }],
    })
  }
  close(err = Error(ui.stopped)) {
    if (this.closed) return
    this.closed = true
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
    this.proc.stdin.end()
    this.proc.kill()
  }
}

export function approval(method: string, params: Interaction, allow: boolean) {
  if (method === 'item/permissions/requestApproval')
    return { permissions: allow ? params.permissions : {}, scope: 'turn' }
  if (
    [
      'item/commandExecution/requestApproval',
      'item/fileChange/requestApproval',
    ].includes(method)
  )
    return { decision: allow ? 'accept' : 'decline' }
}
