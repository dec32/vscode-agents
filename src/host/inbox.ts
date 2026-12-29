import type { Memento } from 'vscode'
import type { Result } from './types'
type Marker = { token: string; pending: boolean }
// Codex exposes turn outcomes, but not whether a result was seen in Agents.
// Store only IDs and outcome markers, never prompts or response content.
export class Inbox {
  private entries: Map<string, Marker>
  private dirty = false
  constructor(private storage?: Memento) {
    this.entries = new Map(
      storage?.get<[string, Marker][]>('agents.inbox', []) || [],
    )
  }
  save(id: string, value: Marker) {
    const old = this.entries.get(id)
    if (old?.token === value.token && old?.pending === value.pending) return
    this.entries.delete(id)
    this.entries.set(id, value)
    while (this.entries.size > 1000)
      this.entries.delete(this.entries.keys().next().value!)
    this.dirty = true
  }
  flush() {
    if (!this.dirty) return
    this.dirty = false
    this.storage?.update('agents.inbox', [...this.entries])
  }
  token(item: Result) {
    return [item.turnId || item.time, item.status].join(':')
  }
  observe<T extends Result>(item: T) {
    if (!item.id || !item.status) return item
    const token = this.token(item)
    const old = this.entries.get(item.id)
    // Existing history is the baseline. A new turn or a transition from
    // in-progress to a terminal state creates a fresh result exactly once.
    // Older versions stored failed and interrupted turns as attention.
    const legacy =
      ['failed', 'interrupted'].includes(item.status) &&
      old?.token === this.token({ ...item, status: 'attention' })
    const pending = old?.token === token || legacy ? old.pending : !!old
    this.save(item.id, { token, pending })
    return { ...item, unread: pending }
  }
  mark(item: Result, pending: boolean) {
    if (!item.id || !item.status || item.status === 'running' || item.waiting)
      return
    this.save(item.id, { token: this.token(item), pending })
    this.flush()
  }
}
