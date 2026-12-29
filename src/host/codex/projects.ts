import { ui } from '../../shared/i18n'
import type { DirectoryList, Folder } from '../../shared/protocol'
import type { NativeProject } from './protocol'
import * as path from 'node:path'
import { Client } from './client'

const sources = ['cli', 'appServer', 'vscode', 'exec']
export function groupProjects(
  folders: Folder[],
  projects: NativeProject[],
  recent: string[],
  used: Set<string>,
  active?: string,
) {
  const native = new Map<string, NativeProject>()
  for (const p of projects) {
    for (const root of p.roots) {
      if (path.isAbsolute(root.path) && !native.has(root.path))
        native.set(root.path, p)
    }
  }
  const seen = new Set()
  const groups: DirectoryList['projects'] = []
  function group(
    label: string,
    items: (string | undefined)[],
    collapsible = false,
  ) {
    const rows = []
    for (const cwd of items) {
      if (!cwd || !path.isAbsolute(cwd) || seen.has(cwd)) continue
      seen.add(cwd)
      const project = native.get(cwd)
      const folder = folders.find((f) => f.cwd === cwd)
      const name = folder?.name || project?.name || path.basename(cwd) || cwd
      rows.push({
        cwd,
        name,
        projectId: project?.id,
        projectName: project?.name,
      })
    }
    if (rows.length) groups.push({ label, rows, collapsible })
  }
  group(ui.current, [active])
  group(
    ui.workspace,
    folders
      .filter((f) => native.has(f.cwd) || used.has(f.cwd))
      .map((f) => f.cwd),
  )
  const other = folders.filter((f) => !seen.has(f.cwd)).map((f) => f.cwd)
  const outside = recent.filter((d) => !other.includes(d) && !seen.has(d))
  group(ui.recentlyUsed, outside.slice(0, 6))
  group(ui.moreWorkspaceFolders, other, true)
  group(ui.moreProjects, [...native.keys()], true)
  group(ui.moreFolders, outside.slice(6), true)
  return groups
}

export class Projects {
  groups: DirectoryList['projects'] = []
  projects: NativeProject[] = []
  cursor?: string | null
  recent: string[] = []
  client: Client | null = null
  constructor(
    private bin: () => string,
    private Transport = Client,
  ) {}
  async list(folders: Folder[], active: string | undefined, more = false) {
    this.cancel()
    const base = folders[0]?.cwd || active
    if (!base) return []
    const c = (this.client = new this.Transport(
      this.bin(),
      base,
      (m) => {
        if (m.id != null)
          c.write({ id: m.id, error: { code: -32601, message: 'Read only' } })
      },
      () => {},
    ))
    try {
      await c.initialize(true)
      const threads = (params: object) =>
        c.request('thread/list', {
          sortKey: 'updated_at',
          modelProviders: [],
          sourceKinds: sources,
          archived: false,
          ...params,
        })
      const projects: NativeProject[] = []
      let cursor: string | null | undefined
      do {
        const page = await c
          .request('project/list', { cursor, limit: 100 })
          .catch(() => ({ data: [], nextCursor: null }))
        projects.push(...page.data)
        cursor = page.nextCursor
      } while (cursor)
      const recentPage = await threads({
        limit: 100,
        cursor: more ? this.cursor : undefined,
      })
      const recent = [
        ...new Set([
          ...(more ? this.recent || [] : []),
          ...recentPage.data.map((t) => t.cwd),
        ]),
      ]
      const used = new Set(recent)
      const missing = folders.filter(
        (f) =>
          !used.has(f.cwd) &&
          !projects.some((p) => p.roots.some((r) => r.path === f.cwd)),
      )
      for (const f of missing)
        if ((await threads({ cwd: f.cwd, limit: 1 })).data.length)
          used.add(f.cwd)
      if (this.client !== c) return
      this.projects = projects
      this.cursor = recentPage.nextCursor
      this.recent = recent
      this.groups = groupProjects(folders, projects, recent, used, active)
      return this.groups
    } finally {
      c.close()
      if (this.client === c) this.client = null
    }
  }
  find(cwd?: string) {
    return this.groups.flatMap((g) => g.rows).find((row) => row.cwd === cwd)
  }
  cancel() {
    this.client?.close()
    this.client = null
  }
}
