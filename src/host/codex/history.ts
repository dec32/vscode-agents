import { ui } from '../../shared/i18n'
import type { Activity, Thread } from '../../shared/protocol'
import { activity } from './activity'
import { Client } from './client'

// Reading history must not resume a thread or take its writer lock.
export class History {
  entries = new Map<string, Thread>()
  client: Client | null = null
  cursorUsed = false
  outcomes = new Map<string, { time: number; value: Activity }>()
  cursor?: string | null
  search = ''
  all = false
  constructor(
    private bin: () => string,
    private Transport = Client,
  ) {}
  private renamedDuringPage = new Map<string, string>()

  async rename(threadId: string, name: string, launchDir: string) {
    const title = name.trim()
    if (!title) throw Error(ui.emptyName)
    const client = new this.Transport(
      this.bin(),
      launchDir,
      (msg) => {
        if (msg.id != null)
          client.write({
            id: msg.id,
            error: { code: -32601, message: 'Unsupported request' },
          })
      },
      () => {},
    )
    try {
      await client.initialize()
      await client.request('thread/name/set', { threadId, name: title })
      const entry = this.entries.get(threadId)
      if (entry) entry.title = title
      if (this.client) this.renamedDuringPage.set(threadId, title)
    } finally {
      client.close()
    }
  }

  cancel() {
    this.renamedDuringPage.clear()
    this.client?.close()
    this.client = null
  }
  async page(cwd: string, more = false, launchDir = cwd) {
    this.cancel()
    this.cursorUsed = more

    if (!cwd || (more && !this.cursor)) return
    const query: Record<string, unknown> = {
      limit: 50,
      sortKey: 'updated_at',
      modelProviders: [],
      sourceKinds: ['cli', 'vscode', 'appServer', 'exec'],
      archived: false,
    }
    if (!this.all) query.cwd = cwd
    if (this.search) query.searchTerm = this.search
    if (more) query.cursor = this.cursor
    const client = new this.Transport(
      this.bin(),
      launchDir,
      (msg) => {
        if (msg.id != null)
          client.write({
            id: msg.id,
            error: { code: -32601, message: 'Read only' },
          })
      },
      () => {},
    )
    this.client = client
    try {
      await client.initialize()
      const result = await client.request('thread/list', query)
      if (client !== this.client) return
      const threads = new Map(result.data.map((t) => [t.id, t]))
      if (this.all && !more && (query.searchTerm || result.nextCursor)) {
        // Search still needs the global activity feed. Otherwise supplement
        // the global page so a quiet project can still open its latest chat.
        const directories = query.searchTerm
          ? [undefined]
          : new Set([launchDir, cwd])
        for (const dir of directories) {
          const extra = { ...query }
          delete extra.searchTerm
          if (dir) extra.cwd = dir
          const page = await client.request('thread/list', extra)
          if (client !== this.client) return
          for (const t of page.data)
            if (!threads.has(t.id)) threads.set(t.id, t)
        }
      }
      const entries = [...threads.values()].filter(
        (t) => !t.archived && t.cwd && (!query.cwd || t.cwd === query.cwd),
      )
      const results = new Map<string, Activity>()
      // Cache terminal outcomes only. Recheck live turns and any changed history.
      const pending = []
      for (const t of entries) {
        const previous = this.outcomes.get(t.id)
        if (t.status?.type === 'active' || t.status?.type === 'systemError')
          results.set(t.id, activity(t.status))
        else if (
          previous &&
          previous.time === t.updatedAt &&
          t.updatedAt &&
          Date.now() - t.updatedAt * 1000 > 60000
        )
          results.set(t.id, previous.value)
        else if (typeof client.latestTurn === 'function') pending.push(t)
      }
      for (let i = 0; i < pending.length; i += 4) {
        if (this.client !== client) return
        await Promise.all(
          pending.slice(i, i + 4).map(async (t) => {
            const turn = await client.latestTurn(t.id).catch(() => null)
            const value = { ...activity(t.status, turn), turnId: turn?.id }
            results.set(t.id, value)
            if (value.status && value.status !== 'running')
              this.outcomes.set(t.id, { time: t.updatedAt, value })
            else this.outcomes.delete(t.id)
          }),
        )
      }
      if (client !== this.client) return
      if (!more) this.entries.clear()
      for (const t of entries) {
        this.entries.set(t.id, {
          id: t.id,
          projectId: t.projectId ?? undefined,
          ...results.get(t.id),
          cwd: t.cwd,
          time: t.updatedAt * 1000,
          title:
            this.renamedDuringPage.get(t.id) ||
            t.name?.trim() ||
            (t.preview?.trim() || ui.untitled)
              .replace(/\s+/g, ' ')
              .slice(0, 120),
        })
      }
      this.cursor = result.nextCursor
    } finally {
      if (client === this.client) this.cancel()
    }
  }
}
