import type { Row } from './protocol'

// Both transports are ordered. A new subscriber gets a full snapshot. After
// that, send only the suffix beginning at the first replaced or appended row.
// Producers replace changed rows instead of mutating individual fields.
export class TranscriptStream {
  private previous: Row[] = []
  private key?: string

  encode<T extends { rows: Row[] }>(state: T, key?: string) {
    let rowsFrom = 0
    const rows = state.rows
    if (key === this.key) {
      while (
        rowsFrom < rows.length &&
        rows[rowsFrom] === this.previous[rowsFrom]
      )
        rowsFrom++
    }
    this.key = key
    this.previous = rows.slice()
    return { rowsFrom, state: { ...state, rows: rows.slice(rowsFrom) } }
  }

  reset() {
    this.previous = []
  }
}

export function restoreRows(previous: Row[], rows: Row[], from = 0) {
  if (!from) return rows
  if (!rows.length && from === previous.length) return previous
  return previous.slice(0, from).concat(rows)
}
