import type { Catalog, Model } from '../../shared/protocol'
import { errorText } from '../errors'
import { Client } from './client'

// Model defaults are directory-specific. Only publish the latest lookup.
export class ModelCatalog {
  private current?: Client
  constructor(
    private bin: () => string,
    private Transport = Client,
  ) {}

  cancel() {
    this.current?.close()
    this.current = undefined
  }

  async load(cwd?: string): Promise<Catalog | undefined> {
    this.cancel()
    if (!cwd) return
    let c: Client | undefined
    try {
      c = new this.Transport(
        this.bin(),
        cwd,
        (message) => {
          if (message.id != null)
            c?.write({
              id: message.id,
              error: { code: -32601, message: 'Read only' },
            })
        },
        () => {},
      )
      this.current = c
      await c.initialize()
      const { config } = await c.request('config/read', { cwd })
      const models: Model[] = []
      let cursor: string | null | undefined
      do {
        const page = await c.request('model/list', { cursor })
        for (const m of page.data)
          models.push({
            id: m.model || m.id,
            label: m.displayName || m.model || m.id,
            efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort),
            effort: m.defaultReasoningEffort,
            default: m.isDefault,
          })
        cursor = page.nextCursor
      } while (cursor)
      if (this.current === c)
        return {
          models,
          model: config.model || models.find((m) => m.default)?.id,
          effort: config.model_reasoning_effort,
        }
    } catch (error) {
      if (!c || this.current === c)
        return { models: [], error: errorText(error) }
    } finally {
      if (c === this.current) this.cancel()
    }
  }
}
