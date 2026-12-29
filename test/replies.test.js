const test = require('node:test')
const assert = require('node:assert/strict')
const { replyActions } = require('../out/shared/replies')
const agent = (text, turnId) => ({ kind: 'agent', text, turnId })
test('one action per reply, even across tool output, diffs and status notes', () => {
  const rows = [
    { kind: 'user' },
    agent('正在检查'),
    { kind: 'tool', text: 'secret output' },
    agent('结果'),
    { kind: 'diff', text: 'diff' },
    agent('**完成**'),
    { kind: 'user' },
    agent('下一轮'),
  ]
  assert.deepEqual(
    [...replyActions(rows)],
    [
      [5, '正在检查\n\n结果\n\n**完成**'],
      [7, '下一轮'],
    ],
  )
})
test('streaming moves the action without duplicating it or adding empty segments', () => {
  const rows = [agent('A', 'a'), agent('', 'a')]
  assert.deepEqual([...replyActions(rows)], [[0, 'A']])
  rows[1].text = 'B'
  assert.deepEqual([...replyActions(rows)], [[1, 'A\n\nB']])
  rows.push(agent('C', 'b'))
  assert.deepEqual(
    [...replyActions(rows)],
    [
      [1, 'A\n\nB'],
      [2, 'C'],
    ],
  )
})
