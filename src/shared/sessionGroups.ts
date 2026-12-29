import { ui } from './i18n'
import type { HistoryPage, Project, Snapshot, Thread } from './protocol'
type Groups = { active: Thread[]; recent: Thread[] }
type Identity = { key: string; name?: string; paths: string[] }
export type ProjectGroup = Identity & {
  pinned: boolean
  items: Thread[]
  unread: Thread[]
}

// Selection only sets aria-current. Never infer activity from an open chat.
export function sessionGroups(state: Snapshot, data: HistoryPage): Groups {
  const active: Thread[] = [],
    recent: Thread[] = [],
    seen = new Set<string>()
  const matches = (t: Thread) =>
    !data.search || t.title?.toLowerCase().includes(data.search.toLowerCase())
  const native = new Map(data.items.map((t) => [t.id, t]))
  function add(t: Thread) {
    if (t.id && seen.has(t.id)) return
    if (t.id) seen.add(t.id)
    const current = t.key
      ? t.key === state.key
      : !!state.thread && t.id === state.thread
    const live =
      t.status === 'running' || (t.status === 'attention' && t.waiting)
    const item = { ...t, current, unread: !live && !!t.unread }
    if (live || item.unread) active.push(item)
    else if (matches(t)) recent.push(item)
  }
  for (const t of state.tasks || []) {
    const saved = native.get(t.id)
    if (!t.status && !saved) continue
    // Newer live work supersedes an unread completion cached by this window.
    const newer =
      saved &&
      !t.live &&
      saved.time > t.time &&
      t.status !== 'running' &&
      saved.status
    add({
      ...t,
      title: saved?.title || t.title,
      projectId: saved?.projectId || t.projectId,
      unread: newer ? saved.unread : t.unread,
      waiting: newer ? saved.waiting : t.waiting,
      status: newer || t.status || saved?.status,
      reason: newer ? saved.reason : t.reason,
    })
  }
  for (const t of data.items) add(t)
  if (state.cwd && state.thread && state.title && !seen.has(state.thread))
    add({
      id: state.thread,
      key: state.key,
      projectId: state.projectId,
      cwd: state.cwd,
      title: state.title,
      time: state.time,
      ...state.activity,
    })
  recent.sort((a, b) => (b.time || 0) - (a.time || 0))
  return { active, recent }
}

// Priority items never consume the five ordinary shortcuts. The project list
// keeps its own chronological order even when a user opens an old result.
export function recentThreads(
  { active, recent }: Groups,
  visited: string[] = [],
  previous: Thread[] = [],
) {
  const rank = (item: Thread) => (item.waiting ? 0 : item.unread ? 2 : 1)
  const priority = [...active].sort(
    (a, b) => rank(a) - rank(b) || b.time - a.time,
  )
  const order = new Map(visited.map((id, index) => [id, index]))
  const position = (item: Thread) =>
    item.current ? -1 : (order.get(item.id ?? '') ?? visited.length)
  const shortcuts = [...recent]
    .sort((a, b) => position(a) - position(b))
    .slice(0, 5)
  // Visits decide membership, not the position of an already visible row.
  // Leave new arrivals in their ranked slots and keep the survivors in order.
  const key = (item: Thread) => item.id ?? item.key
  const positions = new Map(previous.map((item, i) => [key(item), i]))
  const retained = shortcuts
    .filter((item) => positions.has(key(item)))
    .sort((a, b) => positions.get(key(a))! - positions.get(key(b))!)
  let next = 0
  return [
    ...priority,
    ...shortcuts.map((item) =>
      positions.has(key(item)) ? retained[next++] : item,
    ),
  ]
}

// Project membership is independent of the directory used to run a thread.
export function recentProjects(
  recent: Thread[],
  roots: string[],
  projects: Project[] = [],
  active: Thread[] = [],
) {
  const byId = new Map<string, Identity>()
  const byRoot = new Map<string, Identity>()
  for (const { id, name, roots: paths } of projects) {
    const group = { key: 'project:' + id, name, paths }
    byId.set(id, group)
    for (const dir of paths) if (!byRoot.has(dir)) byRoot.set(dir, group)
  }
  for (const dir of roots)
    if (!byRoot.has(dir))
      byRoot.set(dir, { key: 'folder:' + dir, paths: [dir] })
  const pinned = byRoot.get(roots[0])
  const other = { key: 'other', name: ui.otherSessions, paths: [] }
  const groups = new Map<string, ProjectGroup>()
  function add(item: Thread, field: 'items' | 'unread') {
    const project =
      byId.get(item.projectId ?? '') || byRoot.get(item.cwd) || other
    if (!groups.has(project.key))
      groups.set(project.key, {
        ...project,
        pinned: project === pinned,
        items: [],
        unread: [],
      })
    groups.get(project.key)![field].push(item)
  }
  for (const item of recent) add(item, 'items')
  for (const item of active) if (item.unread) add(item, 'unread')
  // Keep first appearance (newest result) order between the two fixed ends.
  const rank = (group: ProjectGroup) =>
    group.pinned ? -1 : group.key === 'other' ? 1 : 0
  return [...groups.values()].sort((a, b) => rank(a) - rank(b))
}

export function projectRows(items: Thread[], showAll: boolean) {
  if (showAll || items.length <= 5) return items
  const shown = items.slice(0, 5)
  const current = items.find((t) => t.current)
  if (current && !shown.includes(current)) shown[4] = current
  return shown
}

export function projectSession({ active, recent }: Groups, cwd: string) {
  const local = active.filter((t) => t.cwd === cwd)
  const newest = (a: Thread, b: Thread) => (b.time || 0) - (a.time || 0)
  local.sort(newest)
  return (
    local.find((t) => t.waiting) ||
    [...local, ...recent.filter((t) => t.cwd === cwd)].sort(newest)[0]
  )
}
