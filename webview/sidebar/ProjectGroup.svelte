<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { untrack } from 'svelte'
  import {
    projectRows,
    type ProjectGroup,
  } from '../../src/shared/sessionGroups'
  import { app } from '../state.svelte'
  import Folder from '../Folder.svelte'
  import ThreadButton from './ThreadButton.svelte'
  let { group }: { group: ProjectGroup } = $props()
  let open = $state(untrack(() => group.pinned))
  let all = $state(false)
  let shown = $derived(projectRows(group.items, all))
  let lastUnread = new Set<string>()
  $effect(() => {
    const tokens = group.unread.map((t) =>
      [t.id || t.key, t.turnId || t.time].join(':'),
    )
    if (tokens.some((t) => !lastUnread.has(t))) open = true
    lastUnread = new Set(tokens)
  })
</script>

{#if group.items.length}
  <details
    class={{ currentProject: group.pinned }}
    open={open || !!app.history.search}
    ontoggle={(e) => {
      if (!app.history.search) open = e.currentTarget.open
    }}
  >
    <summary title={group.paths.join('\n') || group.name}>
      <Folder open={open || !!app.history.search} />
      <span>{group.name || app.directoryName(group.paths[0])}</span>
      {#if group.unread.length}
        <small
          class="unreadCount"
          aria-label={group.unread.length + ' ' + ui.unread.toLowerCase()}
          >{group.unread.length}</small
        >
      {/if}
    </summary>
    {#each shown as item (item.id || item.key)}
      <ThreadButton {item} />
    {/each}
    {#if shown.length < group.items.length}
      <button onclick={() => (all = true)}>{ui.showMore}</button>
    {/if}
  </details>
{/if}
