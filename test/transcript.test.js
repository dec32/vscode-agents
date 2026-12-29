const { test } = require('node:test')
const assert = require('node:assert/strict')
const { TranscriptStream, restoreRows } = require('../out/shared/transcript')

test('stream sends only changed suffixes and resynchronizes on reconnect and selection', () => {
  const stream = new TranscriptStream()
  let visible = []
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    kind: 'agent',
    text: String(i),
  }))
  function check(key, count) {
    const event = stream.encode({ rows }, key)
    assert.equal(event.state.rows.length, count)
    visible = restoreRows(visible, event.state.rows, event.rowsFrom)
    assert.deepEqual(visible, rows)
  }
  check('one', 1000)
  check('one', 0)
  rows.push({ kind: 'agent', text: 'stream' })
  check('one', 1)
  rows[999] = { kind: 'agent', text: 'replacement' }
  check('one', 2)
  rows.pop()
  check('one', 0)
  check('two', 1000)
  stream.reset()
  check('two', 1000)
})
