import { ui } from '../../shared/i18n'
import type { Activity } from '../../shared/protocol'
import type { ThreadStatus } from './protocol'
// Codex separates live thread flags from the persisted outcome of the last turn.
// In particular, notLoaded describes this client, not whether another is working.
export function activity(
  thread?: ThreadStatus | null,
  turn?: { status: string } | null,
): Activity {
  if (thread?.type === 'systemError')
    return { status: 'failed', reason: ui.systemError }
  if (thread?.type === 'active') {
    if (thread.activeFlags?.includes('waitingOnApproval'))
      return { status: 'attention', waiting: true, reason: ui.waitingApproval }
    if (thread.activeFlags?.includes('waitingOnUserInput'))
      return { status: 'attention', waiting: true, reason: ui.waitingInput }
    return { status: 'running' }
  }
  switch (turn?.status) {
    case 'inProgress':
      return { status: 'running' }
    case 'completed':
      return { status: 'done' }
    case 'failed':
      return { status: 'failed', reason: ui.taskFailed }
    case 'interrupted':
      return { status: 'interrupted', reason: ui.taskInterrupted }
    default:
      return {}
  }
}
