<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { app } from '../state.svelte'
  import { above } from './popover'
  const labels: Record<string, string> = {
    none: ui.off,
    minimal: ui.minimal,
    low: ui.low,
    medium: ui.medium,
    high: ui.high,
    xhigh: ui.xhigh,
    max: ui.max,
    ultra: ui.ultra,
    persistent: ui.persistent,
  }
  let catalog = $derived(app.catalog)
  let model = $derived(app.draft.model || catalog.model || '')
  let info = $derived(catalog.models.find((m) => m.id === model))
  let preferred = $derived(
    app.draft.model ? info?.effort : catalog.effort || info?.effort,
  )
  let strength = $derived(app.draft.effort || preferred || ui.defaultValue)
  let name = $derived(
    model.split('/').pop()?.replace(/^gpt-/i, 'GPT-') || ui.defaultModel,
  )
  let short = $derived(name.match(/^GPT-[0-9.]+/)?.[0] || name)
  let title = $derived(
    catalog.error ||
      (model || ui.defaultModel) +
        ' · ' +
        ui.effort +
        ' ' +
        (labels[strength] || strength),
  )
</script>

<button
  id="picker"
  popovertarget="selectors"
  aria-label={ui.modelAndEffort + ' ' + title}
  {title}
>
  <span id="modelName"
    ><span>{short}</span><span class="variant">{name.slice(short.length)}</span
    ></span
  >
  <span id="level">{labels[strength] || strength}</span>
  <svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" /></svg>
</button>
<div id="selectors" popover="auto" {@attach above('picker')}>
  <label for="model">{ui.model}</label>
  <select
    id="model"
    bind:value={app.draft.model}
    onchange={() => (app.draft.effort = '')}
    {title}
  >
    <option value=""
      >{catalog.model
        ? ui.defaultValue + ' · ' + catalog.model.split('/').pop()
        : ui.defaultModel}</option
    >
    {#each catalog.models as modelInfo}
      <option value={modelInfo.id}>{modelInfo.label}</option>
    {/each}
  </select>
  <label for="effort">{ui.effort}</label>
  <select id="effort" bind:value={app.draft.effort}>
    <option value=""
      >{preferred
        ? ui.defaultValue + ' · ' + (labels[preferred] || preferred)
        : ui.defaultEffort}</option
    >
    {#each info?.efforts ?? [] as value}
      <option {value}>{labels[value] || value} · {value}</option>
    {/each}
  </select>
  <div id="policy">
    {app.state.cwd ? app.state.policy || ui.defaultPolicy : ui.openFolder}
  </div>
</div>
