import { ui } from '../shared/i18n'
import { Session } from './codex/session'
import { BackgroundSession, reconnect } from './background'
import type { Prompt, Slot, SessionState } from './types'
import type { Activity, Thread } from '../shared/protocol'

function liveActivity(slot: Slot): Activity {
  const { requests, activity } = slot.state
  if (requests.length)
    return {
      status: 'attention',
      waiting: true,
      reason: requests.some((r) => 'text' in r)
        ? ui.waitingApproval
        : ui.waitingChoice,
    }
  if (slot.running && !activity.waiting) return { status: 'running' }
  return activity
}

// The visible conversation is just a selection. Each task owns its transport,
// approval IDs, attachments and queue, including before Codex returns an ID.
export class Sessions {
  readonly slots = new Map<string, Slot>()
  private seq = 0
  current!: Slot
  constructor(
    private bin: () => string,
    private notify: (slot: Slot) => void,
    private onFinish: (cwd: string | undefined, slot: Slot) => void,
    private Transport?: typeof import('./codex/client').Client,
    private directory?: string,
  ) {}
  create(
    cwd?: string,
    entry: Partial<Thread> & { background?: boolean } = {},
  ): Slot {
    let slot: Slot
    const update = (state: SessionState) => {
      slot.state = state
      if (!state.busy && slot.running) {
        slot.running = false
        slot.time = Date.now()
        slot.unread = this.current !== slot
        slot.settled = true
        this.onFinish(state.cwd, slot)
      }
      this.notify(slot)
    }
    const Type = this.directory ? BackgroundSession : Session
    const session = new Type(this.bin, update, this.Transport)
    slot = {
      key: String(++this.seq),
      title: entry.title || '',
      time: Date.now(),
      attachments: [],
      matches: [],
      pending: Promise.resolve(),
      session,
      state: session.snapshot(),
    }
    if (session instanceof BackgroundSession) {
      session.directory = this.directory
      session.metadata = () => ({ title: slot.title, time: slot.time })
    }
    slot.session.reset(entry.id, cwd)
    slot.session.projectId = entry.projectId
    this.slots.set(slot.key, slot)
    return entry.background ? slot : this.select(slot)
  }
  async restore(selected?: string) {
    if (!this.directory) return
    const links = await reconnect(this.directory)
    let resume
    for (const link of links) {
      const first = link.pending[0]
      if (!('state' in first)) {
        link.socket.destroy()
        continue
      }
      const { state, title, time } = first
      const slot = this.create(state.cwd, {
        id: state.thread,
        title,
        background: true,
      })
      slot.time = time
      slot.running = true
      if (slot.session instanceof BackgroundSession) slot.session.attach(link)
      if (link.id === selected) resume = slot
    }
    if (resume) return this.select(resume)
  }
  select(slot: Slot) {
    this.current = slot
    slot.unread = false
    slot.settled = false
    // Retain live work and background results. Reopen old idle threads from Codex.
    for (const [key, old] of this.slots) {
      if (
        old === slot ||
        old.sending ||
        old.running ||
        old.state.busy ||
        old.unread ||
        old.state.canFork ||
        old.attachments.length
      )
        continue
      if (!old.state.rows.length || this.slots.size > 12) this.slots.delete(key)
    }
    return slot
  }
  changeDraftProject(cwd: string, projectId?: string) {
    const slot = this.current
    if (
      slot.running ||
      slot.sending ||
      slot.state.busy ||
      slot.state.thread ||
      slot.state.rows.length ||
      slot.state.canFork
    )
      return false
    slot.matches = []
    slot.session.projectId = projectId
    slot.session.reset(undefined, cwd)
    return true
  }
  find(thread?: string) {
    if (!thread) return
    return [...this.slots.values()].find((s) => s.state.thread === thread)
  }
  send(slot: Slot, prompt: Prompt) {
    slot.title ||= prompt.title
    slot.running = true
    slot.settled = false
    slot.time = Date.now()
    return slot.session.send(prompt)
  }
  tasks(): Thread[] {
    return [...this.slots.values()]
      .filter(
        (s) =>
          s.running ||
          s.unread ||
          s.state.canFork ||
          (s === this.current && s.settled),
      )
      .map((s) => ({
        key: s.key,
        id: s.state.thread,
        title: s.title,
        cwd: s.state.cwd || '',
        projectId: s.session.projectId,
        time: s.time,
        live: s.running || s.state.canFork,
        unread: !!s.unread,
        ...liveActivity(s),
      }))
      .sort((a, b) => b.time - a.time)
  }
  dispose() {
    for (const slot of this.slots.values()) slot.session.dispose()
  }
}
