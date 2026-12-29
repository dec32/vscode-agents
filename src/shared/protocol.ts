// Everything crossing the VS Code/Webview boundary is plain structured data.
export type RequestId = string | number
export type Activity = {
  status?: 'running' | 'attention' | 'done' | 'failed' | 'interrupted'
  waiting?: boolean
  reason?: string
  turnId?: string
}

export interface Thread extends Activity {
  id?: string
  key?: string
  cwd: string
  title: string
  projectId?: string
  time: number
  live?: boolean
  unread?: boolean
  current?: boolean
}

export interface Folder {
  cwd: string
  name: string
  projectId?: string
  projectName?: string
}
export interface Project {
  id: string
  name: string
  roots: string[]
}
export interface DirectoryList {
  projects: { label: string; rows: Folder[]; collapsible?: boolean }[]
  nativeProjects: Project[]
  moreProjects: boolean
  projectCwd?: string
}
export interface HistoryPage {
  cwd?: string
  search: string
  items: Thread[]
  more: boolean
  message: string
  autoSelectKey?: string
}
export interface Model {
  id: string
  label: string
  efforts: string[]
  effort?: string
  default?: boolean
}
export interface Catalog {
  models: Model[]
  model?: string
  effort?: string
  error?: string
}
export interface Question {
  id: string
  question: string
  options?: { label: string; description?: string }[] | null
  isOther?: boolean
  isSecret?: boolean
}
export type AgentRequest = { id: RequestId } & (
  { text: string } | { questions: Question[] }
)
export interface Row {
  id?: string
  kind: 'agent' | 'user' | 'note' | 'tool' | 'diff'
  text: string
  turnId?: string
  status?: string
  title?: string
}
export interface Draft {
  text: string
  model: string
  effort: string
}
export interface Snapshot {
  key: string
  title: string
  cwd?: string
  thread?: string
  projectId?: string
  time: number
  roots: string[]
  folders: Folder[]
  rows: Row[]
  tasks: Thread[]
  visited: string[]
  activity: Activity
  requests: AgentRequest[]
  attachments: string[]
  queue: { id: string; title: string }[]
  status: string
  policy: string
  busy: boolean
  canFork: boolean
}

export type HostEvent =
  | { type: 'snapshot'; state: Snapshot; rowsFrom?: number }
  | { type: 'history'; sessions: HistoryPage }
  | ({ type: 'projects' } & DirectoryList)
  | { type: 'projectError'; message: string }
  | { type: 'catalog'; catalog: Catalog }
  | { type: 'choices'; key: string; query: string; choices: string[] }
  | { type: 'editQueued'; draft: Draft & { key: string; thread?: string } }
  | { type: 'copied'; copyId: string }
  | { type: 'focus' | 'findSessions' | 'pickProject' }

export type Command =
  | {
      action:
        | 'ready'
        | 'history'
        | 'scope'
        | 'refresh'
        | 'stop'
        | 'fork'
        | 'attach'
        | 'file'
        | 'more'
    }
  | { action: 'new'; cwd?: string }
  | { action: 'switchProject'; cwd: string; composer: boolean }
  | { action: 'chooseFolder'; composer: boolean }
  | { action: 'projects'; more?: boolean }
  | { action: 'autoSelect'; target?: string; id?: string }
  | { action: 'task'; target: string }
  | { action: 'rename'; id: string }
  | { action: 'load' | 'editQueue' | 'cancelQueue'; id: string }
  | { action: 'search' | 'lookup'; query: string }
  | { action: 'pick'; name: string }
  | { action: 'remove'; index: number }
  | ({ action: 'send'; enqueue: boolean; cwd: string } & Draft)
  | { action: 'answer'; id: RequestId; allow?: boolean; values?: string[] }
  | { action: 'copy'; text: string; copyId: string }
  | { action: 'insert'; text: string }
  | { action: 'openLink'; href: string }

export type WebviewMessage = Command & { key?: string }
