import type { Row } from './protocol'

// Only the final nonempty agent row owns the reply action. Keep tool output
// separate so a copied answer contains the original Markdown, in order.
export function replyActions(rows: Row[]) {
  const actions = new Map<number, string>()
  let parts: string[] = [],
    last = -1,
    turn: string | undefined
  function finish() {
    if (last >= 0) actions.set(last, parts.join('\n\n'))
    parts = []
    last = -1
  }
  rows.forEach((r, i) => {
    if (r.kind === 'user' || (turn && r.turnId && turn !== r.turnId)) finish()
    if (r.kind === 'user' || r.turnId) turn = r.turnId
    if (r.kind === 'agent' && r.text?.trim()) {
      parts.push(r.text)
      last = i
    }
  })
  finish()
  return actions
}
