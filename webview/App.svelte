<script lang="ts">
  import { ui } from '../src/shared/i18n'
  import Transcript from './chat/Transcript.svelte'
  import Composer from './composer/Composer.svelte'
  import Sidebar from './sidebar/Sidebar.svelte'
  import ProjectPicker from './sidebar/ProjectPicker.svelte'
  import { preferences, persist } from './state.svelte'

  let divider: HTMLDivElement
  let width = $state(preferences.width)
  let dragOffset = 0
  function resize(value: number) {
    width = Math.min(420, innerWidth * 0.6, Math.max(92, value))
    persist({ width })
  }
  $effect(() => {
    if (width) document.body.style.setProperty('--history-width', width + 'px')
  })
</script>

<section id="chat" aria-label={ui.chat}>
  <Transcript />
  <Composer />
</section>
<!-- A focusable ARIA window splitter supports both pointer and keyboard resizing. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  id="split"
  bind:this={divider}
  role="separator"
  tabindex="0"
  aria-orientation="vertical"
  aria-label={ui.resize}
  aria-valuenow={Math.round((100 * (width ?? innerWidth * 0.34)) / innerWidth)}
  onpointerdown={(e) => {
    if (e.button !== 0) return
    dragOffset = divider.getBoundingClientRect().right - 2 - e.clientX
    divider.setPointerCapture(e.pointerId)
  }}
  onpointermove={(e) => {
    if (divider.hasPointerCapture(e.pointerId))
      resize(innerWidth - e.clientX - dragOffset)
  }}
  onkeydown={(e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      resize(
        innerWidth -
          (divider.getBoundingClientRect().right - 2) +
          (e.key === 'ArrowLeft' ? 12 : -12),
      )
    }
  }}
></div>
<Sidebar />
<ProjectPicker />
