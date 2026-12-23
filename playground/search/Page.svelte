<script lang="ts" module>
  import { recentSearches, SEARCH_TEXT } from '../../src/search.ts'
  import type { Extra, Item } from './data.ts'
  const recent = recentSearches({ key: 'playground:recent', kinds: ['artist', 'song', 'album'] })
  export type PageProps = { language: 'en' | 'fr' | 'es'; query: string; plain: boolean; follow: boolean }
</script>

<script lang="ts">
  import SearchBox from '../../src/search/svelte/SearchBox.svelte'

  /** The playground's /search page: the box as a site's header would hold it. */
  let { language, query, plain, follow }: PageProps = $props()
  const text = $derived(SEARCH_TEXT[language])
  const names = {
    en: { artist: 'Artists', song: 'Songs', album: 'Albums' },
    fr: { artist: 'Artistes', song: 'Titres', album: 'Albums' },
    es: { artist: 'Artistas', song: 'Canciones', album: 'Álbumes' },
  }
  const kinds = $derived(plain ? [] : (['artist', 'song', 'album'] as const).map((kind) => ({ kind, label: names[language][kind], ...(kind === 'album' ? { heading: `${names[language][kind]} & EPs` } : {}) })))
  let went = $state('')
  let followed = $state<string[]>([])

  async function load(typed: string, signal: AbortSignal) {
    const response = await fetch(`/api/suggest?${new URLSearchParams({ q: typed })}`, { signal })
    if (!response.ok) throw new Error(`suggest answered ${response.status}`)
    return (await response.json()) as { groups: { kind: string; rows: Item[] }[]; extra: Extra }
  }
</script>

{#snippet icon(kind: string)}
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    {#if kind === 'artist'}<circle cx="12" cy="8" r="4" /><path d="M4 20c1.5-4 4.500-6 8-6s6.500 2 8 6" />
    {:else if kind === 'song'}<path d="M9 18V5l11-2v13" /><circle cx="6.500" cy="18" r="2.500" /><circle cx="17.500" cy="16" r="2.500" />
    {:else if kind === 'album'}<circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.500" />
    {:else}<path d="M4 6h16M4 12h16M4 18h10" />{/if}
  </svg>
{/snippet}
{#snippet clock()}
  <svg data-testid="recent-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" /></svg>
{/snippet}
{#snippet arrow()}
  <svg data-testid="all-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
{/snippet}

<main class="demo-page">
  <header class="demo-search-top">
    <strong>Tidepool Radio</strong>
    <SearchBox
      {load}
      action="/search"
      searchHref={(typed, kind) => `/search?${new URLSearchParams({ q: typed, ...(kind ? { type: kind } : {}) })}`}
      rowHref={(item: Item) => `/${item.kind}/${item.id}`}
      rowKey={(item) => item.id}
      go={(href) => (went = href)}
      {kinds}
      {icon}
      recentIcon={plain ? undefined : clock}
      allIcon={plain ? undefined : arrow}
      {text}
      {query}
      {recent}
      {language}
      placeholder={plain ? undefined : { en: 'Artists, songs, albums', fr: 'Artistes, titres, albums', es: 'Artistas, canciones, álbumes' }[language]}
      allText={plain ? (typed, extra) => `See all ${extra?.total ?? 0} results for “${typed}”` : undefined}
      onFollow={follow ? (typed) => (followed = [...followed, typed]) : undefined}
    >
      {#snippet row(item)}
        <span class="demo-search-picture" data-kind={item.kind} aria-hidden="true">{item.name[0]}</span>
        <span class="demo-search-text"><b>{item.name}</b><small>{item.note}</small></span>
      {/snippet}
    </SearchBox>
  </header>
  <h1>Search box</h1>
  <p>Type “mar”. The last address it opened: <output data-testid="went">{went || 'none'}</output></p>
  {#if follow}<p>Told while typing: <output data-testid="followed">{JSON.stringify(followed)}</output></p>{/if}
</main>
