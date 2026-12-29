<script lang="ts">
  import { ui } from '../../src/shared/i18n'
  import type { AgentRequest } from '../../src/shared/protocol'
  import { app } from '../state.svelte'
  let { request }: { request: AgentRequest } = $props()
  let choices = $state<Record<string, string>>({})
  let answers = $state<Record<string, string>>({})
  let questions = $derived('questions' in request ? request.questions : [])
  let values = $derived(
    questions.map((q) => {
      if (!q.options?.length || choices[q.id] === 'other')
        return answers[q.id] ?? ''
      if (!choices[q.id]) return ''
      return q.options[Number(choices[q.id])]?.label ?? ''
    }),
  )
</script>

{#if 'text' in request}
  <section>
    {ui.approval}
    <pre>{request.text}</pre>
    <button
      onclick={() =>
        app.send({ action: 'answer', id: request.id, allow: false })}
      >{ui.decline}</button
    >
    <button
      onclick={() =>
        app.send({ action: 'answer', id: request.id, allow: true })}
      >{ui.allow}</button
    >
  </section>
{:else}
  <section class="questions">
    {#each questions as q (q.id)}
      <div class="question">
        <div>{q.question}</div>
        {#if q.options?.length}
          <select
            aria-label={q.question}
            value={choices[q.id] ?? ''}
            onchange={(e) => (choices[q.id] = e.currentTarget.value)}
          >
            <option value="">{ui.choose}</option>
            {#each q.options as option, i}
              <option value={String(i)} title={option.description}
                >{option.label}</option
              >
            {/each}
            {#if q.isOther}<option value="other">{ui.other}</option>{/if}
          </select>
          {#if choices[q.id] && choices[q.id] !== 'other'}
            <small>{q.options[Number(choices[q.id])]?.description || ''}</small>
          {/if}
        {/if}
        {#if !q.options?.length || choices[q.id] === 'other'}
          <input
            type={q.isSecret ? 'password' : 'text'}
            aria-label={q.question}
            autocomplete="off"
            placeholder={ui.answer}
            bind:value={answers[q.id]}
          />
        {/if}
      </div>
    {/each}
    <button onclick={() => app.send({ action: 'answer', id: request.id })}
      >{ui.skip}</button
    >
    <button
      disabled={!values.every((v) => v.trim())}
      onclick={() =>
        app.send({ action: 'answer', id: request.id, values: [...values] })}
      >{ui.submitAnswers}</button
    >
  </section>
{/if}
