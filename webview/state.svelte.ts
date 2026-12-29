import { ui } from '../src/shared/i18n'
import { restoreRows } from '../src/shared/transcript'
import { tick } from 'svelte'
import type {
  Catalog,
  Command,
  DirectoryList,
  Draft,
  HistoryPage,
  HostEvent,
  Snapshot,
  WebviewMessage,
} from '../src/shared/protocol'
import { projectSession, sessionGroups } from '../src/shared/sessionGroups'

type Preferences = { draft?: string; width?: number }
declare function acquireVsCodeApi(): {
  getState(): Preferences | undefined
  setState(state: Preferences): void
  postMessage(message: WebviewMessage): void
}
const host = acquireVsCodeApi()
export const preferences = host.getState() ?? {}
export function persist(patch: Preferences) {
  host.setState(Object.assign(preferences, patch))
}

const blank: Snapshot = {
  key: '',
  title: '',
  time: 0,
  roots: [],
  folders: [],
  tasks: [],
  visited: [],
  rows: [],
  activity: {},
  busy: false,
  canFork: false,
  status: '',
  policy: '',
  attachments: [],
  queue: [],
  requests: [],
}

// One instance per Webview. Immutable snapshots come from the extension.
// Only drafts and presentation preferences are owned by the Webview.
class Workspace {
  state = $state.raw<Snapshot>(blank)
  history = $state.raw<HistoryPage>({
    items: [],
    search: '',
    more: false,
    message: '',
  })
  directories = $state.raw<DirectoryList>({
    projects: [],
    nativeProjects: [],
    moreProjects: false,
  })
  catalog = $state.raw<Catalog>({ models: [] })
  groups = $derived(sessionGroups(this.state, this.history))
  draft = $state<Draft>({
    text: preferences.draft ?? '',
    model: '',
    effort: '',
  })
  private drafts = new Map<string, Draft>()
  suggestions = $state.raw<{ query: string; choices: string[] }>()
  projectError = $state('')
  copied = $state('')
  searching = $state(false)
  projectPicker = $state<'composer' | 'sidebar' | null>(null)
  prompt?: HTMLTextAreaElement
  private copyTimer?: ReturnType<typeof setTimeout>

  connect() {
    window.addEventListener('message', (event: MessageEvent<HostEvent>) =>
      this.receive(event.data),
    )
    this.send({ action: 'ready' })
  }
  send(command: Command) {
    host.postMessage({ ...command, key: this.state.key })
  }
  directoryName(cwd?: string) {
    if (!cwd) return ui.chooseProject
    return (
      this.state.folders.find((f) => f.cwd === cwd)?.name ??
      this.directories.projects
        .flatMap((g) => g.rows)
        .find((p) => p.cwd === cwd)?.name ??
      cwd.split(/[\\/]/).filter(Boolean).pop() ??
      cwd
    )
  }
  private snapshot(next: Snapshot) {
    const old = this.state
    const changed = old.cwd !== next.cwd
    if (old.key && old.key !== next.key) {
      this.drafts.set(old.thread || old.key, { ...this.draft })
      const keepModel = !changed && !next.thread
      this.draft = this.drafts.get(next.thread || next.key) ?? {
        text: '',
        model: keepModel ? this.draft.model : '',
        effort: keepModel ? this.draft.effort : '',
      }
    }
    if (changed) {
      this.catalog = { models: [] }
      if (!next.thread) this.searching = false
    }
    if (changed || next.key !== old.key) this.suggestions = undefined
    this.state = next
  }
  private edit(q: Draft & { key: string; thread?: string }) {
    const key = q.thread || q.key
    const current = this.state.key === q.key
    const prior = current ? this.draft : this.drafts.get(key)
    const text = [prior?.text, q.text].filter(Boolean).join('\n\n')
    const draft = {
      text,
      model: prior?.text ? prior.model : q.model,
      effort: prior?.text ? prior.effort : q.effort,
    }
    if (!current) return this.drafts.set(key, draft)
    this.draft = draft
    void tick().then(() => {
      this.prompt?.focus()
      this.prompt?.setSelectionRange(text.length - q.text.length, text.length)
    })
  }
  private receive(event: HostEvent) {
    switch (event.type) {
      case 'snapshot': {
        const { state, rowsFrom } = event
        if (
          rowsFrom &&
          (state.key !== this.state.key || rowsFrom > this.state.rows.length)
        )
          return this.send({ action: 'ready' })
        return this.snapshot({
          ...state,
          rows: restoreRows(this.state.rows, state.rows, rowsFrom),
        })
      }
      case 'history': {
        const page = event.sessions
        if (page.cwd !== this.state.cwd) return
        this.history = page
        if (
          page.autoSelectKey &&
          page.autoSelectKey === this.state.key &&
          page.cwd &&
          !this.state.thread &&
          !this.state.busy &&
          !this.draft.text &&
          !this.searching
        ) {
          const target = projectSession(this.groups, page.cwd)
          if (target)
            this.send({
              action: 'autoSelect',
              target: target.key,
              id: target.id,
            })
        }
        return
      }
      case 'projects':
        if (event.projectCwd === this.state.cwd) {
          this.directories = event
          this.projectError = ''
        }
        return
      case 'projectError':
        this.projectError = event.message
        return
      case 'catalog':
        this.catalog = event.catalog
        return
      case 'choices':
        if (event.key === this.state.key) this.suggestions = event
        return
      case 'editQueued':
        return this.edit(event.draft)
      case 'copied':
        this.copied = event.copyId
        clearTimeout(this.copyTimer)
        this.copyTimer = setTimeout(() => (this.copied = ''), 1200)
        return
      case 'focus':
        return this.prompt?.focus()
      case 'findSessions':
        this.searching = true
        return
      case 'pickProject':
        this.projectPicker = 'sidebar'
        return
    }
  }
}
export const app = new Workspace()
