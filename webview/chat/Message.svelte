<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import type { Row } from '../../src/shared/protocol'
  import Markdown from './Markdown.svelte'
  import CopyButton from './CopyButton.svelte'
  let { row, reply }: { row: Row; reply?: string } = $props()
  let [text, ...files] = $derived(
    row.kind === 'user' ? row.text.split(/\n\n\[(?:附件|Attachment) /) : [],
  )
  const marks: Record<string, string> = {
    inProgress: '◌',
    completed: '✓',
    failed: '×',
    declined: '−',
  }
</script>

<article class={row.kind}>
  {#if row.kind === 'agent'}
    <Markdown text={row.text} />
    {#if reply}<div class="messageActions">
        <CopyButton text={reply} title={ui.copyReply} />
      </div>{/if}
  {:else if row.kind === 'user'}
    <div class="bubble">
      <div class="messageText">{text}</div>
      {#each files as file}
        <details>
          <summary>{file.split(']\n')[0]}</summary>
          <pre>{file}</pre>
        </details>
      {/each}
    </div>
    <div class="messageActions">
      <CopyButton text={row.text} title={ui.copyMessage} />
    </div>
  {:else if row.kind === 'tool' || row.kind === 'diff'}
    <details>
      <summary title={row.title}
        >{marks[row.status || ''] || 'Δ'} {row.title}</summary
      >
      <div>{row.title}</div>
      {#if row.kind === 'diff'}
        <pre>{#each row.text.split('\n') as line}<span
              class={{
                plus: line.startsWith('+'),
                minus: line.startsWith('-'),
              }}>{line + '\n'}</span
            >{/each}</pre>
      {:else}
        <pre>{row.text || row.title}</pre>
      {/if}
      <CopyButton text={row.text || row.title || ''} />
    </details>
  {:else}
    {row.text}
  {/if}
</article>
