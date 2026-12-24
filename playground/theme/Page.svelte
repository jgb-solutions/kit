<script lang="ts">
  import { THEME_TEXT } from '../../src/theme.ts'
  import ThemeSwitch from '../../src/theme/svelte/ThemeSwitch.svelte'
  import { site, type PageProps } from './site.ts'

  let { language }: PageProps = $props()
</script>

<main>
  <h1>Colours</h1>
  <ThemeSwitch theme={site} text={THEME_TEXT[language]} />
</main>
