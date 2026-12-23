<script lang="ts">
  import { afterNavigate, beforeNavigate, goto, onNavigate } from '$app/navigation'
  import { navigating, page, updated } from '$app/state'
  import { UPDATE_TEXT_EN } from '../../../../../src/update'
  import { connectNavigation, UpdateNote } from '../../../../../src/update/svelte/index.js'
  import { player, site } from '../lib/site'

  declare const BUILD: string
  let { children } = $props()
  let playing = $state(false)

  connectNavigation(site, { beforeNavigate, onNavigate, afterNavigate, goto, navigating, updated })

  $effect(() => {
    if (!player) return
    player.onplay = player.onpause = () => (playing = !player.paused)
    Object.assign(window, { player })
  })
  // What analytics and ads hang on.
  afterNavigate(({ to }) => {
    const page = window as unknown as { views?: (string | undefined)[] }
    page.views = [...(page.views ?? []), to?.url.pathname]
    document.documentElement.dataset['ready'] = ''
  })
</script>

<header>
  <strong>Tidepool Radio, build {BUILD}</strong> <a href="/">Home</a>
  {#each ['one', 'two', 'three'] as id (id)}<a href="/song/{id}" data-sveltekit-preload-data={id === 'three' ? 'hover' : 'off'}>Song {id}</a>{' '}{/each}
  <button type="button" onclick={() => (playing ? player?.pause() : player?.play())}>{playing ? 'Pause' : 'Play'}</button>
</header>
<main>{#key page.url.pathname}{@render children()}{/key}</main>
<UpdateNote updates={site} text={UPDATE_TEXT_EN} warning={playing ? 'Updating stops what’s playing.' : undefined} />
