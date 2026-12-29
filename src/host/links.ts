import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { linkKind } from '../shared/links'

export function fileTarget(href: string, cwd?: string) {
  if (linkKind(href) !== 'file') return
  const fragment = href.match(/#L(\d+)(?:C(\d+))?(?:-L?\d+)?$/i)
  const raw = href.split(/[?#]/, 1)[0]
  const location = raw.match(/:(\d+)(?::(\d+))?$/)
  const file = location ? raw.slice(0, location.index) : raw
  const name = /^file:/i.test(file)
    ? fileURLToPath(file)
    : decodeURIComponent(file)
  if (!name || /^(?:[\\/]{2})/.test(name) || name.includes('\0')) return
  if (!cwd && !path.isAbsolute(name)) return
  const position = fragment || location
  return {
    path: path.resolve(cwd || '', name),
    line: Math.max(0, Number(position?.[1] || 1) - 1),
    column: Math.max(0, Number(position?.[2] || 1) - 1),
  }
}
