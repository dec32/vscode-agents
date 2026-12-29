<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import { tick } from 'svelte'
  import { app, persist } from '../state.svelte'
  const commands = [
    ['new', ui.newChat],
    ['history', ui.history],
    ['stop', ui.stop],
    ['file', ui.file],
    ['selection', ui.selection],
  ] as const
  let selected = $state(0)
  let dismissed = $state<string>()
  let box: HTMLDivElement
  let text = $derived(app.draft.text)
  let lookup = $derived(text.match(/(?:^|\s)@([^\s@]*)$/)?.[1])
  let items = $derived.by(() => {
    if (dismissed === text) return []
    if (/^\/\w*$/.test(text))
      return commands
        .filter(([cmd]) => ('/' + cmd).startsWith(text))
        .map(([cmd, label]) => ({
          label: '/' + cmd + '   ' + label,
          run: () => {
            app.draft.text = ''
            if (cmd !== 'stop' || app.state.busy)
              app.send({ action: cmd === 'selection' ? 'attach' : cmd })
          },
        }))
    if (lookup === undefined || lookup !== app.suggestions?.query) return []
    return app.suggestions.choices.map((name) => ({
      label: name,
      run: () => {
        app.draft.text = text.slice(0, -(lookup!.length + 1))
        app.send({ action: 'pick', name })
      },
    }))
  })
  $effect(() => {
    persist({ draft: text })
    selected = 0
  })
  $effect(() => {
    const query = lookup
    if (query === undefined) return
    const timer = setTimeout(() => app.send({ action: 'lookup', query }), 120)
    return () => clearTimeout(timer)
  })
  function choose(i: number) {
    items[i]?.run()
    app.prompt?.focus()
  }
  function keydown(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229) return
    if (items.length) {
      if (e.key === 'Escape') {
        e.preventDefault()
        dismissed = text
        return
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        selected =
          (selected + (e.key === 'ArrowUp' ? -1 : 1) + items.length) %
          items.length
        void tick().then(() =>
          box.children[selected]?.scrollIntoView({ block: 'nearest' }),
        )
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault()
        choose(selected)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit(e.metaKey || e.ctrlKey)
    }
  }
  export function submit(enqueue = false) {
    if (items.length && text.startsWith('/')) return choose(selected)
    const cwd = app.state.cwd
    if (!text.trim() || !cwd) return
    app.send({ action: 'send', ...app.draft, text: text.trim(), cwd, enqueue })
    app.draft.text = ''
    app.prompt?.focus()
  }
</script>

<div id="suggest" bind:this={box} hidden={!items.length}>
  {#each items as item, i}
    <button class={{ active: selected === i }} onclick={() => choose(i)}
      >{item.label}</button
    >
  {/each}
</div>
<textarea
  id="prompt"
  rows="1"
  aria-label={ui.message}
  placeholder={ui.placeholder}
  bind:this={app.prompt}
  bind:value={app.draft.text}
  oninput={() => (dismissed = undefined)}
  onkeydown={keydown}
></textarea>
