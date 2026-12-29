import type { Uri } from 'vscode'
import type { Activity, Draft, Snapshot } from '../shared/protocol'

export type Attachment = { name: string; text: string }
export type Prompt = Draft & {
  input: string
  title: string
  attachments: Attachment[]
  enqueue: boolean
}
export type SessionState = Pick<
  Snapshot,
  | 'rows'
  | 'activity'
  | 'queue'
  | 'status'
  | 'policy'
  | 'requests'
  | 'busy'
  | 'canFork'
  | 'cwd'
  | 'thread'
>

export interface Slot {
  key: string
  title: string
  time: number
  session: import('./codex/session').Session
  state: SessionState
  pending: Promise<void>
  matches: Uri[]
  attachments: Attachment[]
  running?: boolean
  sending?: boolean
  unread?: boolean
  settled?: boolean
}
export type Result = Activity & { id?: string; time?: number }
