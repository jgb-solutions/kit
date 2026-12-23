<script lang="ts">
  import { onMount } from 'svelte'
  import { createSubscriber } from 'svelte/reactivity'
  import type { UpdateNoteProps } from './props'

  let { updates, text, warning, class: className }: UpdateNoteProps = $props()

  const changed = $derived(createSubscriber(updates.subscribe))
  const now = $derived((changed(), updates.state()))
  onMount(() => updates.start())
</script>

<div role="status" data-slot="update" class={className}>
  {#if now.note}
    <div data-slot="update-note">
      <svg data-slot="update-icon" viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"
        ><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5" /></svg
      >
      <p data-slot="update-text">{now.needed ? text.needed : text.ready}{#if warning}<small>{warning}</small>{/if}</p>
      <button type="button" data-slot="update-button" onclick={updates.update}>{text.update}</button>
      <button type="button" data-slot="update-close" aria-label={text.close} onclick={updates.close}>
        <svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"
          ><path d="M6 6l12 12M18 6 6 18" /></svg
        >
      </button>
    </div>
  {/if}
</div>
