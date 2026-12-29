<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { app } from '../state.svelte'
  let { text, title = ui.copy }: { text: string; title?: string } = $props()
  const copyId = $props.id()
</script>

<button
  class={['copy', { copied: app.copied === copyId }]}
  {title}
  aria-label={title}
  onclick={() => app.send({ action: 'copy', text, copyId })}
>
  <svg aria-hidden="true" viewBox="0 0 20 20">
    <g
      ><rect x="7" y="7" width="10" height="10" rx="2" /><path
        d="M13 5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v7.5A1.5 1.5 0 0 0 4 13h1"
      /></g
    >
    <path class="check" d="m3.5 10 4 4 9-9" />
  </svg>
</button>
