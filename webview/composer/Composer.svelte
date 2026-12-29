<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { app } from '../state.svelte'
  import Prompt from './Prompt.svelte'
  import ModelPicker from './ModelPicker.svelte'
  import RequestCard from './RequestCard.svelte'
  import Folder from '../Folder.svelte'
  import { above } from './popover'
  let state = $derived(app.state)
  let prompt: Prompt
  let attachments: HTMLDivElement
  let projectAction = $derived(
    state.thread || state.busy ? ui.newElsewhere : ui.sessionProject,
  )
  let projectName = $derived(app.directoryName(state.cwd))
  let projectTitle = $derived(
    [
      projectAction,
      state.cwd && !state.roots.includes(state.cwd) ? ui.outside : '',
      state.cwd,
    ]
      .filter(Boolean)
      .join(' · '),
  )
  function attach(action: 'file' | 'attach') {
    attachments.hidePopover()
    app.send({ action })
  }
</script>

<footer>
  {#if state.canFork && !state.busy}
    <button id="fork" onclick={() => app.send({ action: 'fork' })}
      >{ui.fork}</button
    >
  {/if}
  <div id="requests">
    {#each state.requests as request (state.key + ':' + request.id)}
      <RequestCard {request} />
    {/each}
  </div>
  <div id="queue">
    {#each state.queue as item, i (item.id)}
      <div class="queued">
        <span title={item.title}>{i + 1} · {item.title}</span>
        <button
          title={ui.editQueue}
          onclick={() => app.send({ action: 'editQueue', id: item.id })}
          >{ui.edit}</button
        >
        <button
          title={ui.deleteQueue}
          aria-label={ui.deleteQueue}
          onclick={() => app.send({ action: 'cancelQueue', id: item.id })}
          >×</button
        >
      </div>
    {/each}
  </div>
  <div id="status" role="status">{state.status}</div>
  <section id="composer">
    <div id="chips">
      {#each state.attachments as name, index}
        <button
          title={ui.remove + ' ' + name}
          onclick={() => app.send({ action: 'remove', index })}>{name} ×</button
        >
      {/each}
    </div>
    <Prompt bind:this={prompt} />
    <div class="bar" id="tools">
      <button
        id="add"
        popovertarget="attachments"
        aria-label={ui.context}
        title={ui.context}
      >
        <svg viewBox="0 0 20 20"><path d="M10 3v14M3 10h14" /></svg>
      </button>
      <ModelPicker />
      {#if state.busy}
        <button
          id="stop"
          title={ui.stop}
          aria-label={ui.stop}
          onclick={() => app.send({ action: 'stop' })}
        >
          <svg viewBox="0 0 20 20"
            ><rect
              x="5"
              y="5"
              width="10"
              height="10"
              rx="1.5"
              fill="currentColor"
              stroke="none"
            /></svg
          >
        </button>
      {/if}
      <button
        id="send"
        disabled={!app.draft.text.trim() || !state.cwd}
        aria-label={ui.sendNow}
        title={state.busy ? ui.sendHint : ui.send}
        onclick={(e) => prompt.submit(e.metaKey || e.ctrlKey)}
      >
        <svg viewBox="0 0 20 20"><path d="M10 16V4m-6 6 6-6 6 6" /></svg>
      </button>
    </div>
  </section>
  <button
    id="workspacePicker"
    aria-haspopup="dialog"
    aria-controls="projects"
    title={projectTitle}
    aria-label={projectAction + ' · ' + projectName}
    onclick={() => (app.projectPicker = 'composer')}
  >
    <Folder /><span id="workspaceName">{projectName}</span>
    <svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" /></svg>
  </button>
  <div
    id="attachments"
    popover="auto"
    bind:this={attachments}
    {@attach above('add')}
  >
    <button id="file" onclick={() => attach('file')}
      ><svg viewBox="0 0 20 20"><path d="M4 2h8l4 4v12H4zM12 2v5h4" /></svg
      >{ui.file}</button
    >
    <button id="attach" onclick={() => attach('attach')}
      ><svg viewBox="0 0 20 20"
        ><path d="m6 6-4 4 4 4m8-8 4 4-4 4M12 3 8 17" /></svg
      >{ui.selection}</button
    >
  </div>
</footer>
