<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { tick, untrack } from 'svelte'
  import { app } from '../state.svelte'
  import Folder from '../Folder.svelte'
  import type { Folder as Directory } from '../../src/shared/protocol'

  let panel: HTMLDivElement
  let search: HTMLInputElement
  let query = $state('')
  let composer = $derived(app.projectPicker === 'composer')
  let source = $derived(
    app.directories.projectCwd === app.state.cwd &&
      app.directories.projects.length
      ? app.directories.projects
      : [{ label: ui.workspace, collapsible: false, rows: app.state.folders }],
  )
  let groups = $derived(
    source
      .map((g) => ({
        ...g,
        rows: g.rows.filter((p) =>
          [p.name, p.projectName, p.cwd]
            .join(' ')
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        ),
      }))
      .filter((g) => g.rows.length),
  )

  $effect(() => {
    if (!app.projectPicker) return
    query = ''
    panel.showPopover()
    untrack(() => app.send({ action: 'projects' }))
    void tick().then(() => search.focus())
  })
  function choose(dir?: Directory) {
    panel.hidePopover()
    if (!dir) app.send({ action: 'chooseFolder', composer })
    else if (dir.cwd !== app.state.cwd)
      app.send({ action: 'switchProject', cwd: dir.cwd, composer })
    app.prompt?.focus()
  }
  function navigate(e: KeyboardEvent) {
    if (e.isComposing) return
    if (e.key === 'Enter' && e.target === search && query.trim()) {
      e.preventDefault()
      panel.querySelector<HTMLButtonElement>('.projectOption')?.click()
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const targets = [
      search,
      ...Array.from(
        panel.querySelectorAll<HTMLElement>('button,summary'),
      ).filter((el) => el.getClientRects().length),
    ]
    const index = targets.indexOf(e.target as HTMLElement)
    targets[
      Math.max(
        0,
        Math.min(targets.length - 1, index + (e.key === 'ArrowUp' ? -1 : 1)),
      )
    ]?.focus()
  }
</script>

{#snippet entries(rows: Directory[])}
  {#each rows as dir (dir.cwd)}
    <button
      class="projectOption"
      title={dir.cwd}
      aria-current={dir.cwd === app.state.cwd}
      onclick={() => choose(dir)}
    >
      <Folder /><span>{dir.name}</span><small>{dir.cwd}</small>
    </button>
  {/each}
{/snippet}
<div
  id="projects"
  role="dialog"
  aria-label={ui.chooseProject}
  tabindex="-1"
  popover="auto"
  bind:this={panel}
  class={{ fromComposer: composer }}
  onkeydown={navigate}
  ontoggle={(e) => {
    if (e.newState === 'closed') app.projectPicker = null
  }}
>
  <input
    id="projectSearch"
    type="search"
    placeholder={ui.searchProjects + '…'}
    aria-label={ui.searchProjects}
    bind:this={search}
    bind:value={query}
  />
  <div id="projectList">
    {#if app.projectError}<div class="hint">{app.projectError}</div>{/if}
    {#each groups as group (group.label)}
      {#if group.collapsible}
        <details open={!!query}>
          <summary class="sectionLabel">{group.label}</summary>{@render entries(
            group.rows,
          )}
        </details>
      {:else}
        <section>
          <div class="sectionLabel">{group.label}</div>
          {@render entries(group.rows)}
        </section>
      {/if}
    {:else}
      <div class="hint">{source.length ? ui.noDirectories : ui.loading}</div>
    {/each}
    {#if app.directories.moreProjects}
      <button onclick={() => app.send({ action: 'projects', more: true })}
        >{ui.loadFolders}</button
      >
    {/if}
  </div>
  <button id="choose" onclick={() => choose()}>{ui.chooseFolder}</button>
</div>
