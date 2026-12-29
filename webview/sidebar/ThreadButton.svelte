<script lang="ts">
  import { ui, locale } from '../../src/shared/i18n'
  import type { Thread } from '../../src/shared/protocol'
  import { app } from '../state.svelte'
  let { item, shortcut = false }: { item: Thread; shortcut?: boolean } =
    $props()
  const labels = {
    running: ui.running,
    attention: ui.attention,
    done: ui.done,
    failed: ui.failed,
    interrupted: ui.interrupted,
  }
  let status = $derived(item.status && labels[item.status])
  let date = $derived(new Date(item.time))
  let time = $derived(
    !item.time
      ? ''
      : date.toDateString() === new Date().toDateString()
        ? date.toLocaleTimeString(locale, {
            hour: '2-digit',
            minute: '2-digit',
          })
        : date.toLocaleDateString(locale, {
            month: 'numeric',
            day: 'numeric',
          }),
  )
  let title = $derived(
    [
      item.current && ui.currentSession,
      item.unread && ui.unread,
      status,
      item.reason,
      item.title,
      item.cwd,
      item.time && date.toLocaleString(locale),
    ]
      .filter(Boolean)
      .join('\n'),
  )
  let projects = $derived(app.directories.nativeProjects)
  let project = $derived(
    projects.find((p) => p.id === item.projectId) ??
      projects.find((p) => p.roots.includes(item.cwd)),
  )
  function rename() {
    if (item.id) app.send({ action: 'rename', id: item.id })
  }
  function open() {
    if (item.current && !item.unread) return app.prompt?.focus()
    if (item.key) app.send({ action: 'task', target: item.key })
    else if (item.id) app.send({ action: 'load', id: item.id })
  }
</script>

<div class="threadRow">
  <button
    class={['thread', { unread: item.unread }]}
    aria-current={!!item.current}
    {title}
    aria-label={title}
    onkeydown={(e) => {
      if (e.key === 'F2' && item.id) {
        e.preventDefault()
        rename()
      }
    }}
    onclick={open}
  >
    <span>{item.title || ui.newSession}</span>
    <small
      >{shortcut ? project?.name || app.directoryName(item.cwd) : time}</small
    >
    {#if shortcut && (item.status === 'running' || (item.status === 'attention' && item.waiting)) && status}
      <i
        class={'activity ' + item.status}
        title={item.reason || status}
        aria-label={status}
        role="img"
      >
        <svg viewBox="0 0 18 18" aria-hidden="true">
          {#if item.status === 'running'}
            <path d="M16 9a7 7 0 1 1-7-7" />
          {:else}
            <path
              d="M8 3a1.2 1.2 0 0 1 2 0l6.3 11a1.2 1.2 0 0 1-1 1.7H2.7a1.2 1.2 0 0 1-1-1.7Z"
            /><path d="M9 7v3.5M9 13v.1" />
          {/if}
        </svg>
      </i>
    {/if}
  </button>
  {#if item.id}
    <button
      class="rename"
      title={ui.rename + ' (F2)'}
      aria-label={ui.rename + ' · ' + item.title}
      onclick={rename}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path
          d="m10.5 3.5 2 2M2 14l3.5-.8L14 4.7a1.4 1.4 0 0 0 0-2l-.7-.7a1.4 1.4 0 0 0-2 0l-8.5 8.5Z"
        /></svg
      >
    </button>
  {/if}
</div>
