<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { app } from '../state.svelte'
  import { recentProjects, recentThreads } from '../../src/shared/sessionGroups'
  import type { Thread } from '../../src/shared/protocol'
  import ThreadButton from './ThreadButton.svelte'
  import ProjectGroup from './ProjectGroup.svelte'

  // Remember the last rendered order without triggering another render.
  const layout: { previous: Thread[] } = { previous: [] }
  let shortcuts = $derived(
    recentThreads(app.groups, app.state.visited, layout.previous),
  )
  $effect(() => {
    layout.previous = shortcuts
  })
  let projects = $derived(
    recentProjects(
      app.groups.recent,
      app.state.roots,
      app.directories.nativeProjects,
      app.groups.active,
    ),
  )
  let query = $state('')
  let search: HTMLInputElement
  let options: HTMLDivElement
  $effect(() => {
    if (app.searching) search.focus()
    else query = ''
  })
  $effect(() => {
    if (!app.searching) return
    const value = query.trim()
    if (value === app.history.search) return
    const id = setTimeout(
      () => app.send({ action: 'search', query: value }),
      220,
    )
    return () => clearTimeout(id)
  })
  function toggleSearch() {
    app.searching = !app.searching
    if (!app.searching) app.send({ action: 'search', query: '' })
  }
</script>

<aside aria-label={ui.sessionList}>
  <header>
    <strong>{ui.sessions}</strong>
    <button
      id="find"
      title={ui.search}
      aria-label={ui.search}
      onclick={toggleSearch}
    >
      <svg viewBox="0 0 20 20"
        ><circle cx="8" cy="8" r="5.5" /><path d="m12.5 12.5 5 5" /></svg
      >
    </button>
    <button
      id="fresh"
      title={ui.create + ' · ' + (app.state.cwd || '')}
      aria-label={ui.create}
      onclick={() => {
        app.send({ action: 'new' })
        app.prompt?.focus()
      }}
    >
      <svg viewBox="0 0 20 20"><path d="M10 3v14M3 10h14" /></svg>
    </button>
    <button
      id="menu"
      popovertarget="options"
      aria-label={ui.moreActions}
      title={ui.moreActions}>···</button
    >
  </header>
  <div id="options" bind:this={options} popover="auto">
    <button
      onclick={() => {
        options.hidePopover()
        app.projectPicker = 'sidebar'
      }}>{ui.switchProject}…</button
    >
    <button
      onclick={() => {
        options.hidePopover()
        app.send({ action: 'refresh' })
      }}>{ui.refresh}</button
    >
  </div>
  <input
    type="search"
    id="search"
    bind:this={search}
    bind:value={query}
    hidden={!app.searching}
    placeholder={ui.search}
    aria-label={ui.search}
    onkeydown={(e) => {
      if (e.key === 'Escape') toggleSearch()
    }}
  />
  <nav id="sessions" aria-label={ui.history}>
    <section class="recentGroup" aria-label={ui.recent}>
      <div class="sectionLabel">{ui.recent}</div>
      {#each shortcuts as item (item.id || item.key)}
        <ThreadButton {item} shortcut />
      {:else}
        <div class="hint">{ui.noRecent}</div>
      {/each}
    </section>
    <section class="projectGroup" aria-label={ui.projects}>
      <div class="sectionLabel">{ui.projects}</div>
      {#each projects as group (group.key)}
        <ProjectGroup {group} />
      {/each}
      {#if app.history.message || !app.groups.recent.length}
        <div class="hint">
          {app.history.message ||
            (app.history.search ? ui.noMatches : ui.noOthers)}
        </div>
      {/if}
      {#if app.history.more}<button onclick={() => app.send({ action: 'more' })}
          >{ui.loadMore}</button
        >{/if}
    </section>
  </nav>
</aside>
