const test = require('node:test')
const assert = require('node:assert/strict')
const { ModelCatalog } = require('../out/host/codex/catalog')

test('only the latest workspace can publish its Codex model defaults', async () => {
  let release
  class Fake {
    constructor(_, cwd) {
      this.cwd = cwd
    }
    initialize() {}
    close() {}
    async request(method) {
      if (method === 'config/read') {
        if (this.cwd === '/old')
          await new Promise((resolve) => {
            release = resolve
          })
        return { config: { model: this.cwd, model_reasoning_effort: 'high' } }
      }
      assert.equal(method, 'model/list')
      return {
        data: [
          {
            id: 'test',
            supportedReasoningEfforts: [{ reasoningEffort: 'high' }],
          },
        ],
      }
    }
  }
  const catalog = new ModelCatalog(() => '', Fake)
  const old = catalog.load('/old')
  await new Promise((resolve) => setImmediate(resolve))
  const current = await catalog.load('/new')
  release()
  assert.equal(await old, undefined)
  assert.equal(current.model, '/new')
  assert.deepEqual(current.models[0].efforts, ['high'])
})
