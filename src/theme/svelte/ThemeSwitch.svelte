<script lang="ts">
  import { onMount } from 'svelte'
  import { THEME_ICONS, THEMES, type Theme } from '../../theme.ts'
  import type { ThemeSwitchProps } from './props'

  let { theme, text, class: className }: ThemeSwitchProps = $props()

  // The server doesn't know the choice: 'system' first, there and here.
  let now = $state<Theme>('system')
  onMount(() => {
    now = theme.get()
    return theme.subscribe(() => (now = theme.get()))
  })
</script>

<div role="group" aria-label={text.label} data-slot="theme-switch" class={className}>
  {#each THEMES as option (option)}
    <button
      type="button"
      data-slot="theme-option"
      data-option={option}
      aria-pressed={option === now}
      aria-label={text[option]}
      title={text[option]}
      onclick={() => theme.set(option)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
        ><path d={THEME_ICONS[option]} /></svg
      >
    </button>
  {/each}
</div>
