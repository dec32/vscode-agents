import { ui } from '../../shared/i18n'
import type { Row } from '../../shared/protocol'
import type { Item } from './protocol'

export function row(item: Item): Row | undefined {
  const { id, type, status } = item
  switch (type) {
    case 'userMessage':
      return {
        id,
        kind: 'user',
        text: item.content.map((c) => c.text || c.path || '').join('\n'),
      }
    case 'agentMessage':
    case 'plan':
      return { id, kind: 'agent', text: item.text }
    case 'commandExecution':
      return {
        id,
        kind: 'tool',
        title: item.command,
        text: (item.aggregatedOutput || '').slice(-50000),
        status,
      }
    case 'fileChange':
      return {
        id,
        kind: 'diff',
        title: item.changes.map((c) => c.path).join(', '),
        text: item.changes.map((c) => c.path + '\n' + c.diff).join('\n'),
        status,
      }
    case 'mcpToolCall':
      return {
        id,
        kind: 'tool',
        title: item.server + ' · ' + item.tool,
        text: item.error?.message || '',
        status,
      }
    case 'webSearch':
      return {
        id,
        kind: 'tool',
        title: ui.webSearch + ' ' + item.query,
        text: '',
        status,
      }
  }
}
