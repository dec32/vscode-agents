<script lang="ts">
  import { mount, unmount } from 'svelte'
  import { renderMarkdown, followLinks } from './markdown'
  import CodeActions from './CodeActions.svelte'
  let { text }: { text: string } = $props()
  let body: HTMLDivElement
  let html = $derived(renderMarkdown(text))
  // Markdown can contain nested code blocks. Mount controls next to each pre
  // only when this reply changes, and dispose them before replacing its HTML.
  $effect(() => {
    if (!html) return
    const controls = Array.from(body.querySelectorAll('pre'), (pre) =>
      mount(CodeActions, {
        target: pre.parentElement!,
        anchor: pre,
        props: {
          text: pre.textContent ?? '',
          language:
            pre.firstElementChild?.className.replace('language-', '') ?? '',
        },
      }),
    )
    return () => {
      for (const control of controls) void unmount(control)
    }
  })
</script>

<div class="reply" bind:this={body} {@attach followLinks}>{@html html}</div>
