<script lang="ts">
  let { open = false }: { open?: boolean } = $props()
</script>

<svg aria-hidden="true" viewBox="0 0 20 20">
  {#if open}
    <path
      d="M1.5 15V5a1 1 0 0 1 1-1h5l2 2H15a1 1 0 0 1 1 1v2M1.5 15l3-6h14l-3 7h-13Z"
    />
  {:else}
    <path
      d="M2 15V5a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
    />
  {/if}
</svg>
