import { ui, setLanguage } from '../shared/i18n'
import { TranscriptStream } from '../shared/transcript'
import * as v from 'vscode'
import { editorActions } from './editor'
import * as path from 'node:path'
import { configureWebview } from './webview'
import { executable } from './codex/client'
import { createHistory } from './historyView'
import type { HostEvent, WebviewMessage } from '../shared/protocol'
import type { Slot } from './types'
import { Sessions } from './sessions'

export async function activate(ctx: v.ExtensionContext) {
  setLanguage(v.env.language)
  let visited = ctx.workspaceState.get<string[]>('agents.visited', [])
  let selectedWorker = ctx.workspaceState.get<string>('agents.selectedWorker')
  let view: v.WebviewView | undefined, timer: NodeJS.Timeout | undefined
  const roots = () =>
    (v.workspace.workspaceFolders || []).map((f) => f.uri.fsPath)
  const bin = () =>
    executable(v.workspace.getConfiguration('relay').get('executable'))
  const emit = (msg: HostEvent) => {
    void view?.webview.postMessage(msg)
  }
  const history = createHistory(
    ctx,
    bin,
    async (entry) => {
      if (!path.isAbsolute(entry.cwd)) return
      const old = pool.find(entry.id)
      if (
        old &&
        (old.running ||
          old.unread ||
          old.state.busy ||
          old.state.canFork ||
          (old === pool.current && !entry.unread) ||
          old.attachments.length)
      )
        return select(old)
      if (old) pool.slots.delete(old.key)
      const slot = pool.create(entry.cwd, entry)
      select(slot)
      await slot.session.read(entry, roots()[0])
      if (slot.session.thread === entry.id && pool.current === slot)
        history.mark(entry)
    },
    emit,
  )
  const pool = new Sessions(
    bin,
    () => {
      if (!timer)
        timer = setTimeout(() => {
          timer = undefined
          post()
        }, 60)
    },
    (dir: string | undefined, slot: Slot) => {
      if (!slot.state.canFork && slot.state.activity.turnId)
        history.mark(
          { id: slot.state.thread, ...slot.state.activity },
          slot.unread,
        )
      if (dir === pool.current.session.cwd) history.refresh()
    },
    undefined,
    ctx.storageUri && path.join(ctx.storageUri.fsPath, 'running'),
  )
  const transcript = new TranscriptStream()
  function post() {
    const slot = pool.current
    if (!view || !slot) return
    const id = slot.state.thread
    if (id && visited[0] !== id) {
      visited = [id, ...visited.filter((previous) => previous !== id)].slice(
        0,
        30,
      )
      void ctx.workspaceState.update('agents.visited', visited)
    }
    const worker = slot.session.workerId
    if (worker !== selectedWorker) {
      selectedWorker = worker
      ctx.workspaceState.update('agents.selectedWorker', worker)
    }
    emit({
      type: 'snapshot',
      ...transcript.encode(
        {
          ...slot.state,
          key: slot.key,
          time: slot.time,
          tasks: pool.tasks(),
          visited,
          projectId: slot.session.projectId,
          title: slot.title,
          roots: roots(),
          folders: (v.workspace.workspaceFolders || []).map((f) => ({
            cwd: f.uri.fsPath,
            name: f.name,
          })),
          attachments: slot.attachments.map((a) => a.name),
        },
        slot.key,
      ),
    })
  }
  function select(slot: Slot | undefined, autoSelect = false) {
    if (!slot) return
    pool.select(slot)
    if (!slot.state.busy && !slot.state.canFork && slot.state.activity.turnId)
      history.mark({ id: slot.state.thread, ...slot.state.activity })
    post()
    history.update(
      slot.session.cwd,
      autoSelect ? slot.key : undefined,
      !!slot.state.thread,
    )
  }
  function fresh(dir: string | undefined, autoSelect = false) {
    if (dir && (!history.allowed(dir) || !path.isAbsolute(dir))) return
    select(
      pool.create(dir, { projectId: history.projects.find(dir)?.projectId }),
      autoSelect,
    )
  }
  fresh(roots()[0])
  const resumed = await pool.restore(selectedWorker)
  if (resumed) select(resumed)
  const editor = editorActions(post, emit)
  async function handle(m: WebviewMessage) {
    const slot = pool.current,
      session = slot.session
    if (m.key && m.key !== slot.key && !['ready', 'task'].includes(m.action))
      return
    switch (m.action) {
      case 'ready':
        transcript.reset()
        post()
        return history.ready()
      case 'history':
        return emit({ type: 'findSessions' })
      case 'rename': {
        const local = pool.find(m.id)
        const entry = history.data.entries.get(m.id)
        const directory = entry?.cwd || local?.state.cwd
        if (!directory) return
        const title = entry?.title || local?.title || ''
        const name = (
          await v.window.showInputBox({
            title: ui.rename,
            value: title,
            valueSelection: [0, title.length],
            validateInput: (value) => (value.trim() ? undefined : ui.emptyName),
          })
        )?.trim()
        if (!name || name === title) return
        try {
          await history.rename(m.id, name, directory)
          const live = pool.find(m.id)
          if (live) live.title = name
          post()
        } catch (error) {
          void v.window.showErrorMessage(
            ui.renameFailed + ' · ' + String(error),
          )
        }
        return
      }
      case 'task':
        return select(pool.slots.get(m.target))
      case 'chooseFolder':
      case 'switchProject': {
        const dir =
          m.action === 'chooseFolder' ? await history.action(m) : m.cwd
        if (!dir || pool.current !== slot || dir === session.cwd) return
        if (!history.allowed(dir) || !path.isAbsolute(dir)) return
        if (
          m.composer &&
          pool.changeDraftProject(dir, history.projects.find(dir)?.projectId)
        ) {
          post()
          history.update(dir)
        } else fresh(dir, !m.composer)
        return
      }
      case 'autoSelect':
        if (
          slot.running ||
          slot.sending ||
          slot.state.thread ||
          slot.attachments.length
        )
          return
        if (m.target) {
          const target = pool.slots.get(m.target)
          if (target?.state.cwd === session.cwd) select(target)
          return
        }
        if (m.id) return history.action({ action: 'load', id: m.id })
        return
      case 'projects':
      case 'scope':
      case 'search':
      case 'refresh':
      case 'load':
      case 'more':
        return history.action(m)
      case 'new':
        return fresh(m.cwd || session.cwd || roots()[0])
      case 'fork':
        if (
          v.workspace.isTrusted &&
          session.cwd &&
          session.blocked &&
          !session.busy
        ) {
          slot.running = true
          return session.fork()
        }
        return
      case 'send': {
        slot.sending = true
        try {
          await slot.pending
        } finally {
          slot.sending = false
        }
        if (m.cwd && m.cwd !== session.cwd)
          return session.note(ui.projectChanged)
        if (!v.workspace.isTrusted || !session.cwd)
          return session.note(ui.trustedFolder)
        const input = m.text.trim()
        if (!input) return
        const text =
          input +
          slot.attachments
            .map(
              (a) =>
                '\n\n[' +
                ui.attachment +
                ' ' +
                a.name +
                ']\n' +
                a.text +
                '\n[/' +
                ui.attachment +
                ']',
            )
            .join('')
        const attachments = slot.attachments
        slot.attachments = []
        session.projectId ||= history.projects.find(session.cwd)?.projectId
        return pool.send(slot, {
          text,
          title: input.slice(0, 65),
          input,
          attachments,
          enqueue: m.enqueue === true,
          model: m.model,
          effort: m.effort,
        })
      }
      case 'cancelQueue':
      case 'editQueue': {
        const prompt = await session.takeQueued(m.id)
        if (!prompt || m.action === 'cancelQueue') return
        slot.attachments.push(...(prompt.attachments || []))
        post()
        return emit({
          type: 'editQueued',
          draft: {
            key: slot.key,
            thread: slot.state.thread,
            text: prompt.input || prompt.text,
            model: prompt.model,
            effort: prompt.effort,
          },
        })
      }
      case 'stop':
        return session.stop()
      case 'answer':
        return session.answer(m.id, m.allow === true, m.values)
      case 'attach':
      case 'lookup':
      case 'pick':
      case 'file':
      case 'remove':
      case 'copy':
      case 'openLink':
      case 'insert':
        return editor(slot, m)
    }
  }
  ctx.subscriptions.push(
    v.window.registerWebviewViewProvider(
      'relay.chat',
      {
        resolveWebviewView(panel) {
          view = panel
          const w = panel.webview
          w.onDidReceiveMessage((m) =>
            handle(m).catch((err) => pool.current.session.note(err.message)),
          )
          panel.onDidChangeVisibility(() => {
            history.visible(panel.visible)
            if (panel.visible) {
              transcript.reset()
              post()
            }
          })
          panel.onDidDispose(() => {
            if (view === panel) {
              view = undefined
              history.visible(false)
            }
          })
          configureWebview(ctx, w)
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  )
  const focus = async () => {
    await v.commands.executeCommand('relay.chat.focus')
    for (let i = 0; i < 25 && !view; i++)
      await new Promise((r) => setTimeout(r, 40))
  }
  const commands = {
    open: focus,
    new: async () => {
      await focus()
      await handle({ action: 'new' })
      emit({ type: 'focus' })
    },
    history: async () => {
      await focus()
      emit({ type: 'findSessions' })
    },
    attach: async () => {
      await editor(pool.current, { action: 'attach' })
      await focus()
    },
  }
  for (const [key, fn] of Object.entries(commands))
    ctx.subscriptions.push(v.commands.registerCommand('relay.' + key, fn))
  ctx.subscriptions.push(
    v.workspace.onDidChangeWorkspaceFolders(() => {
      if (!pool.current.session.cwd) fresh(roots()[0])
      history.action({ action: 'projects' })
      history.refresh()
      post()
    }),
    {
      dispose() {
        clearTimeout(timer)
        pool.dispose()
      },
    },
  )
  if (ctx.extensionMode === v.ExtensionMode.Test)
    return {
      handle,
      history,
      pool,
      get session() {
        return pool.current.session
      },
      get view() {
        return view
      },
    }
}
