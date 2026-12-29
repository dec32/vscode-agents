// Only the fields used by this extension. VS Code and Svelte never consume RPC objects.
import type { Question, RequestId } from '../../shared/protocol'

export interface ThreadStatus {
  type: string
  activeFlags?: string[]
}
export interface NativeThread {
  id: string
  cwd: string
  status?: ThreadStatus
  archived?: boolean
  updatedAt: number
  name?: string
  preview?: string
  projectId?: string | null
}
export interface NativeProject {
  id: string
  name: string
  roots: { path: string }[]
}
export interface Turn {
  id: string
  status: string
  items: Item[]
  error?: { message: string }
}
export type Item = { id: string; status?: string } & (
  | { type: 'userMessage'; content: { text?: string; path?: string }[] }
  | { type: 'agentMessage' | 'plan'; text: string }
  | { type: 'commandExecution'; command: string; aggregatedOutput?: string }
  | { type: 'fileChange'; changes: { path: string; diff: string }[] }
  | {
      type: 'mcpToolCall'
      server: string
      tool: string
      error?: { message: string }
    }
  | { type: 'webSearch'; query: string }
)
export interface Interaction {
  threadId: string
  permissions?: unknown
  questions?: Question[]
}
type Notification = {
  'serverRequest/resolved': { requestId: RequestId }
  'thread/status/changed': { status: ThreadStatus }
  'turn/started': { turn: Turn }
  'turn/completed': { turn: Turn }
  'item/started': { item: Item }
  'item/completed': { item: Item }
  error: { error?: { message: string } }
  'turn/diff/updated': { diff: string }
}
type Delta =
  | 'item/agentMessage/delta'
  | 'item/commandExecution/outputDelta'
  | 'item/plan/delta'
type Events = Notification & Record<Delta, { itemId: string; delta: string }>
export type ServerMessage =
  | { id: RequestId; method: string; params: Interaction }
  | {
      [K in keyof Events]: {
        id?: undefined
        method: K
        params: Events[K] & { threadId?: string; turnId?: string }
      }
    }[keyof Events]

type Connection = {
  thread: NativeThread
  model?: string
  reasoningEffort?: string
  approvalPolicy: unknown
  approvalsReviewer?: unknown
  activePermissionProfile?: unknown
  sandbox: { type: string }
}
type Page<T> = { data: T[]; nextCursor?: string | null }
type NativeModel = {
  model?: string
  id: string
  displayName: string
  isDefault: boolean
  supportedReasoningEfforts: { reasoningEffort: string }[]
  defaultReasoningEffort?: string
}
export interface RpcResults {
  initialize: unknown
  'config/read': { config: { model?: string; model_reasoning_effort?: string } }
  'model/list': Page<NativeModel>
  'project/list': Page<NativeProject>
  'thread/name/set': Record<string, never>
  'thread/list': Page<NativeThread>
  'thread/turns/list': Page<Turn>
  'thread/read': { thread: NativeThread & { turns: Turn[] } }
  'thread/start': Connection
  'thread/resume': Connection
  'thread/fork': Connection
  'turn/start': { turn: Turn }
  'turn/steer': { turnId: string }
  'turn/interrupt': unknown
}
