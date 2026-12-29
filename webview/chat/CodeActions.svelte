<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { app } from '../state.svelte'
  import CopyButton from './CopyButton.svelte'
  let { text, language }: { text: string; language: string } = $props()
</script>

<div class="label">
  {language}
  <CopyButton {text} title={ui.copyCode} />
  <button
    title={ui.insertEditor}
    onclick={() => app.send({ action: 'insert', text })}>{ui.insert}</button
  >
</div>
