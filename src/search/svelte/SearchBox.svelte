<script lang="ts" generics="Row, Extra">
  import type { Component, ComponentProps } from 'svelte'
  import { createSubscriber } from 'svelte/reactivity'
  import { searchBox } from '../../search.ts'
  import type { SearchBoxProps } from './props.ts'
  import type SearchPanel from './SearchPanel.svelte'

  /**
   * The search box: a plain GET form that works before the page's JavaScript and without it, with an ARIA combobox on
   * top. Empty, it lists the visitor's recent searches; typing shows suggestions under it. What it does is kit/search;
   * this draws it, on `data-slot` parts (kit/search.css, or the app's own styles). The pop-up's code loads on first use.
   */
  let {
    load,
    action,
    searchHref,
    allHref,
    rowHref,
    rowKey,
    rowLabel,
    go,
    row,
    kinds = [],
    startKind,
    icon,
    recentIcon,
    allIcon,
    before,
    after,
    announce,
    allText,
    prepare,
    text,
    placeholder,
    query = '',
    recent,
    language = '',
    minLetters,
    pause,
    keepPrevious,
    answers,
    onFollow,
    hidden = {},
    class: className,
    inputClass,
    iconClass,
    children,
  }: SearchBoxProps<Row, Extra> = $props()

  const id = $props.id()
  const listId = `${id}-list`

  // Settings are read once; what a page can change under the box is a getter or a call.
  // svelte-ignore state_referenced_locally
  const box = searchBox<Row, Extra>({
    text: query,
    load: (typed, signal) => load(typed, signal),
    onOpen: (chosen) => leaveFor(rowHref(chosen)),
    onSearch: (typed, kind) => leaveFor(searchHref(typed, kind)),
    recent,
    get kinds() {
      return kinds.map((option) => option.kind)
    },
    ...(startKind ? { startKind: () => startKind?.() ?? null } : {}),
    get language() {
      return language
    },
    ...(minLetters === undefined ? {} : { minLetters }),
    ...(pause === undefined ? {} : { pause }),
    ...(keepPrevious === undefined ? {} : { keepPrevious }),
    ...(answers ? { answers } : {}),
    ...(onFollow ? { onFollow: (typed: string) => onFollow?.(typed) } : {}),
  })
  let Panel = $state.raw<Component<ComponentProps<typeof SearchPanel<Row, Extra>>> | null>(null)
  const subscribe = createSubscriber((update) => box.subscribe(update))
  const now = $derived.by(() => {
    subscribe()
    return box.state()
  })
  /** Open, and drawn: until the pop-up's code is here, the arrows and Enter must not act on what nobody sees. */
  const shown = $derived(now.panel !== null && Panel !== null)

  // The page's address can bring another query (Back, a link).
  // Not on the first run: what was typed before the page's code ran would be lost.
  // svelte-ignore state_referenced_locally
  let last = query
  $effect(() => {
    if (query === last) return
    last = query
    box.setText(query)
  })
  $effect(() => box.stop)

  let input = $state<HTMLInputElement>()

  let loading = false
  /** Once. If it can't be fetched, the form still searches, and the next use tries again. */
  async function loadPanel() {
    if (Panel || loading) return
    loading = true
    try {
      const [module] = await Promise.all([import('./SearchPanel.svelte'), prepare?.()])
      Panel = module.default as unknown as typeof Panel
    } catch {
      // Offline, or a new version was deployed since the page loaded.
    } finally {
      loading = false
    }
  }

  function type(typed: string) {
    void loadPanel()
    box.type(typed)
  }

  /** On a touch screen, the keyboard goes away with the pop-up: it would cover the results, or the page that opens. */
  function hideKeyboard() {
    if (globalThis.matchMedia?.('(pointer: coarse)').matches) input?.blur()
  }
  function leaveFor(href: string) {
    hideKeyboard()
    go(href)
  }

  /** Puts the cursor in the box, without scrolling the page to it. */
  export function focus() {
    input?.focus({ preventScroll: true })
  }

  /**
   * Closes the pop-up when the focus leaves the form. A press inside it leaves the focus in the field, on links and buttons
   * too: Safari gives them no focus, so the pop-up would be gone before the click.
   */
  function closeOnLeave(form: HTMLFormElement) {
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && form.contains(event.relatedTarget)) return
      // A moment later: the focus also leaves while Svelte removes the focused element, when nothing may change.
      queueMicrotask(() => box.close())
    }
    const onMouseDown = (event: MouseEvent) => {
      if (event.target instanceof Element && !event.target.closest('input, select, textarea')) event.preventDefault()
    }
    // An iPhone leaves the focus in the field when the page beside it is tapped. (Scrolling isn't a tap: no pointerup.)
    const onTap = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || !shown || (event.target instanceof Node && form.contains(event.target))) return
      input?.blur()
      box.close()
    }
    document.addEventListener('pointerup', onTap)
    form.addEventListener('focusout', onFocusOut)
    form.addEventListener('mousedown', onMouseDown)
    return () => {
      document.removeEventListener('pointerup', onTap)
      form.removeEventListener('focusout', onFocusOut)
      form.removeEventListener('mousedown', onMouseDown)
    }
  }
</script>

<form
  role="search"
  {action}
  data-slot="search"
  data-open={shown || undefined}
  class={className}
  onsubmit={(event) => {
    event.preventDefault()
    if (!now.query) return
    box.submit()
    hideKeyboard()
  }}
  {@attach closeOnLeave}
>
  <svg data-slot="search-icon" class={iconClass} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"
    ><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg
  >
  <input
    bind:this={input}
    id="{id}-input"
    bind:value={
      () => now.text,
      // Text typed before the page's code ran arrives here too: shown, and asked for only if the visitor is still in it.
      (typed) => (document.activeElement?.id === `${id}-input` ? type(typed) : box.setText(typed))
    }
    name="q"
    type="search"
    data-slot="search-input"
    class={inputClass}
    onfocus={() => (box.open(), void loadPanel())}
    onkeydown={(event) => {
      if ((Panel || event.key === 'Escape') && box.key(event)) event.preventDefault()
    }}
    placeholder={placeholder ?? text.placeholder}
    aria-label={text.label}
    maxlength="100"
    autocomplete="off"
    spellcheck="false"
    enterkeyhint="search"
    role="combobox"
    aria-autocomplete="list"
    aria-expanded={shown}
    aria-controls={listId}
    aria-activedescendant={shown && now.active >= 0 ? `${listId}-${now.active}` : undefined}
  />
  {#each Object.entries(hidden) as [name, value] (name)}<input type="hidden" {name} {value} />{/each}
  {@render children?.()}
  <div data-slot="search-panel" hidden={!shown}>
    {#if Panel && shown}
      <Panel {box} state={now} {listId} {text} {kinds} {icon} {recentIcon} {allIcon} {row} {rowHref} {rowKey} {rowLabel} {before} {after} {announce} {allText} {searchHref} {allHref} go={leaveFor} remember={recent} {focus} />
    {/if}
  </div>
</form>
