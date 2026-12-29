import { ui } from '../shared/i18n'
import * as v from 'vscode'
import { History } from './codex/history'
import { ModelCatalog } from './codex/catalog'
import { Inbox } from './inbox'
import { Projects } from './codex/projects'
import type { Command, HostEvent, Thread } from '../shared/protocol'
import type { Result } from './types'

export function createHistory(
  ctx: v.ExtensionContext,
  bin: () => string,
  open: (entry: Thread) => Promise<void>,
  post: (event: HostEvent) => void,
) {
  const data = new History(bin)
  data.all = true
  const inbox = new Inbox(ctx.workspaceState)
  function mark(item: Result, pending = false) {
    inbox.mark(item, pending)
    const row = item.id && data.entries.get(item.id)
    if (row && item.status && item.status !== 'running' && !item.waiting) {
      Object.assign(row, {
        status: item.status,
        turnId: item.turnId || row.turnId,
        unread: pending,
        waiting: false,
        reason: item.reason,
      })
      publish()
    }
  }
  let cwd: string | undefined,
    generation = 0,
    active = false
  const models = new ModelCatalog(bin)
  async function catalog() {
    const catalog = await models.load(cwd)
    if (catalog) post({ type: 'catalog', catalog })
  }
  const projects = new Projects(bin)
  const chosen = new Set()
  let visible = true,
    projectGeneration = 0
  const folders = () =>
    (v.workspace.workspaceFolders || []).map((f) => ({
      cwd: f.uri.fsPath,
      name: f.name,
    }))
  const allowed = (dir: string) =>
    !!dir &&
    (dir === cwd ||
      folders().some((f) => f.cwd === dir) ||
      chosen.has(dir) ||
      !!projects.find(dir))
  async function discover(more = false) {
    const token = ++projectGeneration
    try {
      const groups = await projects.list(folders(), cwd, more)
      if (groups && token === projectGeneration)
        post({
          type: 'projects',
          projects: groups,
          nativeProjects: (projects.projects || []).map(
            ({ id, name, roots }) => ({
              id,
              name,
              roots: roots.map((root) => root.path),
            }),
          ),
          moreProjects: !!projects.cursor,
          projectCwd: cwd,
        })
    } catch (err) {
      if (token === projectGeneration)
        post({ type: 'projectError', message: String(err) })
    }
  }
  function publish(message = '', autoSelectKey?: string) {
    post({
      type: 'history',
      sessions: {
        autoSelectKey,
        cwd,
        items: [...data.entries.values()],
        message,
        more: !!data.cursor,
        search: data.search,
      },
    })
  }
  async function refresh(more = false, autoSelectKey?: string) {
    if (!active || !visible) return
    const token = ++generation
    if (!cwd) {
      publish(ui.selectFolder)
      return
    }
    try {
      await data.page(cwd, more, folders()[0]?.cwd || cwd)
      if (token !== generation) return
      for (const [id, item] of data.entries)
        data.entries.set(id, inbox.observe(item))
      inbox.flush()
      publish(
        data.entries.size || data.cursor
          ? ''
          : data.search
            ? ui.noMatches
            : ui.noSessions,
        autoSelectKey,
      )
    } catch (err) {
      if (token === generation) publish(String(err))
    }
  }
  const commands = {
    refresh: () => {
      catalog()
      return refresh()
    },
    more: () => refresh(true),
    scope: () => post({ type: 'pickProject' }),
    search: () => post({ type: 'findSessions' }),
    load: (id: string) => {
      const entry = data.entries.get(id)
      if (entry) return open(entry)
    },
  }
  for (const [name, fn] of Object.entries(commands))
    ctx.subscriptions.push(v.commands.registerCommand('relay.' + name, fn))
  const tick = setInterval(() => {
    if (!data.client && !data.cursorUsed) refresh()
  }, 15000)
  ctx.subscriptions.push({
    dispose() {
      generation++
      projectGeneration++
      clearInterval(tick)
      projects.cancel()
      data.cancel()
      models.cancel()
    },
  })
  return {
    data,
    async rename(id: string, name: string, directory: string) {
      await data.rename(id, name, folders()[0]?.cwd || directory)
      publish()
    },
    mark,
    projects,
    refresh,
    allowed,
    visible(value: boolean) {
      visible = value
      if (visible) refresh()
    },
    ready() {
      active = true
      visible = true
      discover()
      return commands.refresh()
    },
    async action(m: Command) {
      if (m.action === 'projects') return discover(m.more)
      if (m.action === 'chooseFolder') {
        const result = await v.window.showOpenDialog({
          canSelectMany: false,
          canSelectFiles: false,
          canSelectFolders: true,
          openLabel: ui.useFolder,
        })
        if (result?.[0]) {
          const dir = result[0].fsPath
          chosen.add(dir)
          return dir
        }
        return
      }
      if (m.action === 'search') {
        data.search = m.query.trim()
        return refresh()
      }
      if (m.action === 'load') return commands.load(m.id)
      if (m.action === 'scope' || m.action === 'more' || m.action === 'refresh')
        return commands[m.action]()
    },
    update(
      dir: string | undefined,
      autoSelectKey?: string,
      selectingThread = false,
    ) {
      if (dir === cwd) return
      cwd = dir
      if (!selectingThread) data.search = ''
      if (active) {
        catalog()
        // Opening a result must not discard the current page or search.
        if (selectingThread && data.entries.size && !data.client) publish()
        else refresh(false, autoSelectKey)
        discover()
      }
    },
  }
}
