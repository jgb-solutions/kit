<script lang="ts" generics="Row, Extra">
  import type { RecentSearches, SearchBox, SearchState, SearchText } from '../../search.ts'
  import type { SearchBoxProps } from './props.ts'

  /** What hangs under the search box: recent searches, or the filters, the suggestions by kind and "See all". */
  let {
    box,
    state: now,
    listId,
    text,
    kinds,
    icon,
    recentIcon,
    allIcon,
    row,
    rowHref,
    rowKey,
    rowLabel,
    before,
    after,
    announce,
    allText,
    searchHref,
    allHref = searchHref,
    go,
    remember,
    focus,
  }: {
    box: SearchBox<Row, Extra>
    state: SearchState<Row, Extra>
    listId: string
    text: SearchText
    kinds: NonNullable<SearchBoxProps<Row, Extra>['kinds']>
    remember: RecentSearches | undefined
    focus: () => void
  } & Pick<
    SearchBoxProps<Row, Extra>,
    'icon' | 'recentIcon' | 'allIcon' | 'row' | 'rowHref' | 'rowKey' | 'rowLabel' | 'before' | 'after' | 'announce' | 'allText' | 'searchHref' | 'allHref' | 'go'
  > = $props()

  const optionId = (index: number) => `${listId}-${index}`
  const filters = $derived(kinds.length > 1 ? [{ kind: null, label: text.all }, ...kinds] : [])
  /** Where each group's first row is among all rows. */
  const starts = $derived(now.groups.map((_, index) => now.groups.slice(0, index).reduce((sum, group) => sum + group.rows.length, 0)))
  const headed = $derived(kinds.length > 1)
  const knownKind = (kind: string | undefined) => (kinds.some((option) => option.kind === kind) ? (kind ?? null) : null)
  const labelOf = (kind: string) => kinds.find((option) => option.kind === kind)?.label ?? kind
  const headingOf = (kind: string) => kinds.find((option) => option.kind === kind)?.heading ?? labelOf(kind)

  function leave() {
    remember?.add(now.query, now.kind)
    box.close()
  }
  const moment = $derived({ query: now.query, extra: now.extra, leave })

  /** A plain press is handled here; with a modifier key, the link opens a tab as links do. */
  function press(event: MouseEvent, action: () => void) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    action()
  }

  let chips: HTMLElement | undefined = $state()
  function onChipKey(event: KeyboardEvent, index: number) {
    if (event.altKey) {
      if (box.key(event)) event.preventDefault()
      return
    }
    const last = filters.length - 1
    const next = { Home: 0, End: last, ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1 }[event.key]
    const chosen = next === undefined ? undefined : filters[next]
    if (next === undefined || !chosen) return
    event.preventDefault()
    box.choose(chosen.kind)
    chips?.querySelectorAll('button')[next]?.focus()
  }
</script>

{#if now.panel === 'recent'}
  <div data-slot="search-head">
    <p data-slot="search-heading">{@render recentIcon?.()}{text.recent}</p>
    <button type="button" data-slot="search-clear" onclick={() => (box.clearRecent(), focus())}>{text.clear}</button>
  </div>
  <!-- On each search, not on the list: screen readers read it where the arrows are. -->
  <span id="{listId}-remove" hidden>{text.removeHint}</span>
  <ul id={listId} role="listbox" aria-label={text.recent} data-slot="search-list">
    {#each now.recent as item, index (item.query)}
      <li role="presentation" data-slot="search-item" data-active={index === now.active || undefined} onmousemove={() => box.highlight(index)}>
        <a
          id={optionId(index)}
          role="option"
          aria-selected={index === now.active}
          aria-describedby="{listId}-remove"
          href={searchHref(item.query, knownKind(item.kind))}
          tabindex="-1"
          data-slot="search-recent"
          onclick={(event) => press(event, () => box.pick(index))}
        >
          <svg data-slot="search-mark" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
            ><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg
          >
          <span data-slot="search-term">{item.query}</span>
          {#if item.kind && headed && knownKind(item.kind)}<small data-slot="search-term-kind">{@render icon?.(item.kind)}{labelOf(item.kind)}</small>{/if}
        </a>
        <!-- For a pointer: a list of options can't hold buttons. The keyboard has Delete, a screen reader the ones below. -->
        <button type="button" tabindex="-1" aria-hidden="true" title={text.remove(item.query)} data-slot="search-remove" onclick={() => (box.removeRecent(item.query), focus())}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </li>
    {/each}
  </ul>
  <!-- For a screen reader on a phone, which has no Delete key. Not in the Tab order. Hidden by the script
    that draws them, whatever styles the app has; a strict Content-Security-Policy allows that. -->
  <div
    style:position="absolute"
    style:overflow="hidden"
    style:width="1px"
    style:height="1px"
    style:clip-path="inset(50%)"
    style:white-space="nowrap"
  >
    {#each now.recent as item (item.query)}
      <button type="button" tabindex="-1" onclick={() => (box.removeRecent(item.query), focus())}>{text.remove(item.query)}</button>
    {/each}
  </div>
{:else if now.panel === 'suggestions'}
  {#if filters.length > 0 && now.found}
    <div bind:this={chips} role="radiogroup" aria-label={text.show} data-slot="search-kinds">
      {#each filters as option, index (option.kind)}
        <button
          type="button"
          role="radio"
          aria-checked={option.kind === now.kind}
          aria-keyshortcuts="Alt+{index + 1}"
          tabindex={option.kind === now.kind ? 0 : -1}
          data-slot="search-kind"
          onclick={() => box.choose(option.kind)}
          onkeydown={(event) => onChipKey(event, index)}>{@render icon?.(option.kind ?? 'all')}{option.label}</button
        >
      {/each}
    </div>
  {/if}
  {#if now.found}{@render before?.(moment)}{/if}
  <ul id={listId} role="listbox" aria-label={text.suggestions} data-slot="search-list">
    {#snippet options(rows: readonly Row[], start: number)}
      {#each rows as item, place (`${rowKey(item)} ${place}`)}
        <li
          role="presentation"
          data-slot="search-item"
          data-active={start + place === now.active || undefined}
          onmousemove={() => box.highlight(start + place)}
        >
          <a
            id={optionId(start + place)}
            role="option"
            aria-selected={start + place === now.active}
            aria-label={rowLabel?.(item)}
            href={rowHref(item)}
            tabindex="-1"
            data-slot="search-row"
            onclick={(event) => press(event, () => box.pick(start + place))}>{@render row(item)}</a
          >
        </li>
      {/each}
    {/snippet}
    {#each now.groups as group, index (index)}
      {#if headed}
        <li role="presentation">
          <ul role="group" aria-label={headingOf(group.kind)} data-slot="search-group">
            <li role="presentation" aria-hidden="true" data-slot="search-heading">{@render icon?.(group.kind)}{headingOf(group.kind)}</li>
            {@render options(group.rows, starts[index] ?? 0)}
          </ul>
        </li>
      {:else}
        {@render options(group.rows, starts[index] ?? 0)}
      {/if}
    {/each}
  </ul>
  {#if now.found}{@render after?.(moment)}{/if}
  <div aria-live="polite" data-slot="search-foot">
    {#if now.found}
      {#if announce && now.extra !== undefined}<span data-slot="search-announce">{announce(now.extra)}</span>{/if}
      {#if now.groups.length === 0}<p data-slot="search-message">{text.noneOfKind}</p>{/if}
      <a href={allHref(now.query, now.kind)} data-slot="search-all" onclick={(event) => press(event, () => (leave(), go(allHref(now.query, now.kind))))}
        >{allText ? allText(now.query, now.extra) : text.seeAll(now.query)}{@render allIcon?.()}</a
      >
    {:else}
      <p data-slot="search-message">
        {now.status === 'error' ? text.unavailable : now.status === 'done' ? text.none(now.query) : text.searching}
      </p>
    {/if}
  </div>
{/if}
