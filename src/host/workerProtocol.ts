import * as net from 'node:net'
import { createInterface } from 'node:readline'
import type { RequestId, Row } from '../shared/protocol'
import type { Prompt, SessionState } from './types'

import type { Language } from '../shared/i18n'
export type WorkerHello = { token: string; language: Language }
export type WorkerInit = {
  language: Language
  directory: string
  id: string
  token: string
  bin: string
  cwd?: string
  thread?: string
  projectId?: string
  rows: Row[]
  prompt: Prompt
  fork: boolean
  title: string
  time: number
  queue: (Prompt & { id: string })[]
  immediate: Prompt[]
}
export type WorkerCommand =
  | { action: 'received' | 'stop' }
  | { action: 'send'; prompt: Prompt }
  | { action: 'answer'; id: RequestId; allow: boolean; values?: string[] }
  | { action: 'take'; id: string }
  | { action: 'note'; text: string }
export type WorkerSnapshot = {
  state: SessionState
  rowsFrom?: number
  title: string
  time: number
  projectId?: string
  blocked: Prompt | null
}
export type WorkerReply = WorkerSnapshot | { taken: string; prompt?: Prompt }
export function endpoint(id: string) {
  return process.platform === 'win32'
    ? '\\\\.\\pipe\\vscode-agents-' + id
    : '/tmp/vscode-agents-' + id + '.sock'
}
export function write(
  socket: net.Socket,
  data: WorkerCommand | WorkerReply | WorkerHello,
) {
  socket.write(JSON.stringify(data) + '\n')
}
export function messages<T>(socket: net.Socket, receive: (message: T) => void) {
  createInterface({ input: socket }).on('line', (line) => {
    let data
    try {
      data = JSON.parse(line)
    } catch {
      return socket.destroy()
    }
    receive(data)
  })
}
