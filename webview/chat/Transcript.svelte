<script lang="ts">
  import { tick } from 'svelte'
  import { replyActions } from '../../src/shared/replies'
  import { app } from '../state.svelte'
  import Message from './Message.svelte'
  let main: HTMLElement
  let previousKey = ''
  let replies = $derived(replyActions(app.state.rows))
  $effect.pre(() => {
    const key = app.state.key
    const switching = previousKey !== key
    previousKey = key
    if (
      switching ||
      !main ||
      main.scrollHeight - main.scrollTop - main.clientHeight < 75
    )
      void tick().then(() => (main.scrollTop = main.scrollHeight))
  })
</script>

<main bind:this={main}>
  <div id="log">
    {#key app.state.key}
      {#each app.state.rows as row, i (row.id ? row.turnId + ':' + row.id : i)}
        <Message {row} reply={replies.get(i)} />
      {/each}
    {/key}
  </div>
</main>
