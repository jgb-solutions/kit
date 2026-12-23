import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import { searchBox } from '../../search'
import type { SearchBoxProps } from './props'
import type { SearchPanelProps } from './SearchPanel'

const magnifier = (className: string | undefined) => (
  <svg
    data-slot="search-icon"
    className={className}
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.25"
    strokeLinecap="round"
  >
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
)

/**
 * The search box: a plain GET form that works before the page's JavaScript and without it, with an ARIA combobox on
 * top. Empty, it lists the visitor's recent searches; typing shows suggestions under it. What it does is kit/search;
 * this draws it, on `data-slot` parts (kit/search.css, or the app's own styles). The pop-up's code loads on first use.
 */
export function SearchBox<Row, Extra = undefined>(props: SearchBoxProps<Row, Extra>) {
  const { action, text, placeholder, query = '', hidden = {}, className, inputClassName, iconClassName, children, ref } = props
  const id = useId()
  const listId = `${id}-list`

  // What a page can change under the box is read when it's needed, from the last render that was shown.
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  const input = useRef<HTMLInputElement>(null)
  /** On a touch screen, the keyboard goes away with the pop-up: it would cover the results, or the page that opens. */
  function hideKeyboard() {
    if (globalThis.matchMedia?.('(pointer: coarse)').matches) input.current?.blur()
  }
  function leaveFor(href: string) {
    hideKeyboard()
    latest.current.go(href)
  }
  // Settings are read once.
  const [box] = useState(() => {
    const { recent, minLetters, pause, keepPrevious, answers, startKind, onFollow } = props
    return searchBox<Row, Extra>({
      text: query,
      load: (typed, signal) => latest.current.load(typed, signal),
      onOpen: (chosen) => leaveFor(latest.current.rowHref(chosen)),
      onSearch: (typed, kind) => leaveFor(latest.current.searchHref(typed, kind)),
      recent,
      get kinds() {
        return (latest.current.kinds ?? []).map((option) => option.kind)
      },
      get language() {
        return latest.current.language ?? ''
      },
      ...(startKind ? { startKind: () => latest.current.startKind?.() ?? null } : {}),
      ...(minLetters === undefined ? {} : { minLetters }),
      ...(pause === undefined ? {} : { pause }),
      ...(keepPrevious === undefined ? {} : { keepPrevious }),
      ...(answers ? { answers } : {}),
      ...(onFollow ? { onFollow: (typed: string) => latest.current.onFollow?.(typed) } : {}),
    })
  })
  const now = useSyncExternalStore(box.subscribe, box.state, box.state)
  const [Panel, setPanel] = useState<ComponentType<SearchPanelProps<Row, Extra>> | null>(null)
  /** Open, and drawn: until the pop-up's code is here, the arrows and Enter must not act on what nobody sees. */
  const shown = now.panel !== null && Panel !== null

  const focus = () => input.current?.focus({ preventScroll: true })
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus({ preventScroll: true }) }), [])

  const loading = useRef(false)
  /** Once. If it can't be fetched, the form still searches, and the next use tries again. */
  async function loadPanel() {
    if (Panel || loading.current) return
    loading.current = true
    try {
      const [module] = await Promise.all([import('./SearchPanel'), latest.current.prepare?.()])
      setPanel(() => module.SearchPanel as ComponentType<SearchPanelProps<Row, Extra>>)
    } catch {
      // Offline, or a new version was deployed since the page loaded.
    } finally {
      loading.current = false
    }
  }

  /** Text can also arrive without the visitor being in the field (a browser that fills it in): shown, not asked for. */
  function type(typed: string) {
    if (document.activeElement !== input.current) return box.setText(typed)
    void loadPanel()
    box.type(typed)
  }

  // Text typed before the page's code ran: React keeps it in the field and says nothing.
  const typeNow = useRef(type)
  useLayoutEffect(() => {
    const typed = input.current?.value
    if (typed !== undefined && typed !== box.state().text) typeNow.current(typed)
    return box.stop
  }, [box])

  // The part of the pop-up that had the focus can go away under the visitor (Back, another tab). React says nothing then.
  useEffect(() => {
    if (shown && document.activeElement === document.body) box.close()
  })

  // An iPhone leaves the focus in the field when the page beside it is tapped. (Scrolling isn't a tap: no pointerup.)
  useEffect(() => {
    if (!shown) return
    const onTap = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || (event.target instanceof Node && input.current?.form?.contains(event.target))) return
      input.current?.blur()
      box.close()
    }
    document.addEventListener('pointerup', onTap)
    return () => document.removeEventListener('pointerup', onTap)
  }, [box, shown])

  // The page's address can bring another query (Back, a link).
  // Not on the first run: what was typed before the page's code ran would be lost.
  const last = useRef(query)
  useEffect(() => {
    if (query === last.current) return
    last.current = query
    box.setText(query)
  }, [box, query])

  return (
    <form
      role="search"
      action={action}
      data-slot="search"
      data-open={shown || undefined}
      className={className}
      onSubmit={(event) => {
        event.preventDefault()
        if (!now.query) return
        box.submit()
        hideKeyboard()
      }}
      // Closes the pop-up when the focus leaves the form.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) box.close()
      }}
      // A press leaves the focus in the field, on links and buttons too: Safari gives them no focus, so the pop-up would be
      // gone before the click.
      onMouseDown={(event) => {
        if (event.target instanceof Element && !event.target.closest('input, select, textarea')) event.preventDefault()
      }}
    >
      {magnifier(iconClassName)}
      <input
        ref={input}
        id={`${id}-input`}
        value={now.text}
        onChange={(event) => type(event.currentTarget.value)}
        name="q"
        type="search"
        data-slot="search-input"
        className={inputClassName}
        onFocus={() => {
          box.open()
          void loadPanel()
        }}
        onKeyDown={(event) => {
          const { key, code, altKey, ctrlKey, metaKey } = event
          if ((Panel || key === 'Escape') && box.key({ key, code, altKey, ctrlKey, metaKey, isComposing: event.nativeEvent.isComposing }))
            event.preventDefault()
        }}
        placeholder={placeholder ?? text.placeholder}
        aria-label={text.label}
        maxLength={100}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && now.active >= 0 ? `${listId}-${now.active}` : undefined}
      />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <div data-slot="search-panel" hidden={!shown}>
        {Panel && shown && <Panel {...props} go={leaveFor} box={box} state={now} listId={listId} focus={focus} />}
      </div>
    </form>
  )
}
