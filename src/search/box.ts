import { cleanQuery, type RecentSearch, type RecentSearches } from './recent'

/** Suggestions of one kind, best first. */
export type SearchGroup<Row> = { kind: string; rows: readonly Row[] }

/** What an app's `load` answers: its groups in the order to show them (the best group first). */
export type SearchAnswer<Row, Extra = undefined> = {
  groups: readonly SearchGroup<Row>[]
  /** Anything else the app shows with them (a total, "did you mean"). */
  extra?: Extra
  /** False for an answer that isn't worth keeping (a limit was reached). */
  keep?: boolean
}

export type SearchBoxOptions<Row, Extra = undefined> = {
  /** The text it starts with: the page's own query. */
  text?: string
  /**
   * Asks for suggestions. Throw when there is no good answer: the box says so, and Enter still searches. Check what
   * the address sent before returning it. `signal` is aborted by the next letter.
   */
  load: (query: string, signal: AbortSignal) => Promise<SearchAnswer<Row, Extra>>
  /** A suggestion was chosen: go to its page. */
  onOpen: (row: Row, query: string) => void
  /** A whole search (Enter, "See all", a recent one): go to the results, with the filter. */
  onSearch: (query: string, kind: string | null) => void
  recent?: RecentSearches | undefined
  /** The filters after "All", in order. None: no filters. */
  kinds?: readonly string[]
  /** The filter an empty box starts with each time it opens: the page's own section, or null for "All". */
  startKind?: (() => string | null) | undefined
  /** The page's language: answers of one are never shown in another. */
  language?: string
  /** Letters before it asks (2: many Chinese, Japanese and Korean names are that short). */
  minLetters?: number
  /** How long typing must rest before it asks, in milliseconds. */
  pause?: number
  /** Keep showing the last suggestions until the next ones arrive (the default), or empty the list at each letter. */
  keepPrevious?: boolean
  /** Answers already given, so that typing back and forth doesn't ask again. Pass one Map to share it between boxes. */
  answers?: Map<string, SearchAnswer<Row, Extra>>
  /**
   * On the results page, which already shows what's found: no suggestions, and this is told what is typed after
   * `followPause`, to update the page.
   */
  onFollow?: ((query: string) => void) | undefined
  followPause?: number
}

export type SearchState<Row, Extra = undefined> = {
  text: string
  /** `text` without the spaces around it. */
  query: string
  status: 'idle' | 'loading' | 'done' | 'error'
  /** What the pop-up shows. */
  panel: 'recent' | 'suggestions' | null
  /** The chosen filter; null is "All". */
  kind: string | null
  recent: readonly RecentSearch[]
  /** The groups shown, with the filter applied. Their rows, one after the other, are what the arrows walk through. */
  groups: readonly SearchGroup<Row>[]
  /** Any suggestion at all, whatever the filter. */
  found: boolean
  extra: Extra | undefined
  /** The highlighted row, counted through all groups; -1 for none. */
  active: number
}

/** The parts of a KeyboardEvent the box reads. */
export type SearchKey = {
  key: string
  code: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  isComposing?: boolean
}

export type SearchBox<Row, Extra = undefined> = {
  /** The same object until something changes (React's useSyncExternalStore needs that). */
  state(): SearchState<Row, Extra>
  subscribe(listener: () => void): () => void
  /** The visitor typed. */
  type(text: string): void
  /** The page has another query (Back, a link): shown in the box without opening or asking. */
  setText(text: string): void
  /** The field took the focus. */
  open(): void
  close(): void
  /** A key in the field. True: the box used it, so call `preventDefault()`. */
  key(event: SearchKey): boolean
  choose(kind: string | null): void
  highlight(index: number): void
  /** A press on row `index`, counted as `active` is. */
  pick(index: number): void
  /** Enter, or "See all". */
  submit(): void
  removeRecent(query: string): void
  clearRecent(): void
  /** Stops what is under way. The box works again if it is used again. */
  stop(): void
}

const REMEMBERED = 100

/** The app checks its answers; this only makes sure that one of the wrong shape is a failure, and never breaks the box. */
function checked<Row, Extra>(given: SearchAnswer<Row, Extra>): SearchAnswer<Row, Extra> {
  const { extra, keep } = given
  const groups = given.groups.map(({ kind, rows }) => ({ kind, rows }))
  for (const { rows } of groups)
    if (!Array.isArray(rows) || rows.some((row) => row === null || row === undefined)) throw new TypeError('an answer without rows')
  return { groups, ...(extra === undefined ? {} : { extra }), ...(keep === undefined ? {} : { keep }) }
}

export function searchBox<Row, Extra = undefined>(options: SearchBoxOptions<Row, Extra>): SearchBox<Row, Extra> {
  const { load, recent, minLetters = 2, pause = 150, keepPrevious = true, followPause = 300 } = options
  // Read each time: a component gives them as getters, and a page can change them.
  const kindsNow = () => options.kinds ?? []
  const answers = options.answers ?? new Map<string, SearchAnswer<Row, Extra>>()
  const listeners = new Set<() => void>()

  let text = options.text ?? ''
  let opened = false
  let status: SearchState<Row, Extra>['status'] = 'idle'
  let kind: string | null = null
  let active = -1
  /** The arrows highlighted it, not the mouse. */
  let byKeyboard = false
  let answer: SearchAnswer<Row, Extra> | null = null
  /** The language of the last question. */
  let asked = ''
  /** What `onFollow` was last told, or the page last gave. */
  let followed = text
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  let shown = compute()

  /** The chosen filter, while the page still has it. */
  function kindOf() {
    return kind !== null && kindsNow().includes(kind) ? kind : null
  }
  function queryOf() {
    return cleanQuery(text)
  }

  function compute(): SearchState<Row, Extra> {
    const query = queryOf()
    const list = recent?.list() ?? []
    const chosen = kindOf()
    const showing = !options.onFollow && query.length >= minLetters && status !== 'idle'
    const all = showing && answer ? answer.groups : []
    return {
      text,
      query,
      status,
      panel: !opened ? null : query === '' ? (list.length > 0 ? 'recent' : null) : showing ? 'suggestions' : null,
      kind: chosen,
      recent: list,
      groups: all.filter((group) => group.rows.length > 0 && (chosen === null || group.kind === chosen)),
      found: all.some((group) => group.rows.length > 0),
      extra: showing ? answer?.extra : undefined,
      active,
    }
  }

  function changed() {
    shown = compute()
    for (const listener of listeners) listener()
  }
  let unsubscribe: (() => void) | undefined
  /** The list can change under the visitor (another tab): Enter must not run a search that wasn't highlighted. */
  function recentChanged() {
    if (shown.panel === 'recent') active = -1
    changed()
  }

  const rows = () => shown.groups.flatMap((group) => group.rows)
  const count = () => (shown.panel === 'recent' ? shown.recent.length : shown.panel === 'suggestions' ? rows().length : 0)

  function stop() {
    clearTimeout(timer)
    request?.abort()
    request = undefined
  }

  /** A question on its way is given up, and asked again when the box is used again. */
  function drop() {
    if (request) {
      status = 'idle'
      answer = null
    }
    stop()
  }

  function remember(key: string, given: SearchAnswer<Row, Extra>) {
    if (given.keep === false) return
    answers.set(key, given)
    // The oldest goes first.
    if (answers.size > REMEMBERED) answers.delete(answers.keys().next().value as string)
  }

  function ask() {
    stop()
    const query = queryOf()
    if (options.onFollow) {
      timer = setTimeout(() => follow(query), followPause)
      return
    }
    if (query.length < minLetters) {
      status = 'idle'
      answer = null
      return
    }
    const keyOf = () => `${(asked = options.language ?? '')} ${query.toLowerCase()}`
    const known = answers.get(keyOf())
    if (known) {
      try {
        answer = checked(known)
        status = 'done'
        return
      } catch {
        answers.delete(keyOf())
      }
    }
    if (!keepPrevious) answer = null
    const controller = new AbortController()
    request = controller
    timer = setTimeout(async () => {
      status = 'loading'
      changed()
      try {
        // Now, as `load` reads the page's language now.
        const key = keyOf()
        const given = checked(await load(query, controller.signal))
        remember(key, given)
        // Only the newest question's answer is shown.
        if (controller.signal.aborted) return
        request = undefined
        answer = given
        status = 'done'
      } catch {
        // Cancelled by the next letter: not a failure.
        if (controller.signal.aborted) return
        request = undefined
        answer = null
        status = 'error'
      }
      // Other rows now: Enter must not open one that wasn't highlighted.
      active = -1
      changed()
    }, pause)
  }

  function follow(query: string, entered = false) {
    // One letter is on its way to being a word; an empty box shows everything again.
    if (query === followed || (query.length === 1 && !entered)) return
    followed = query
    options.onFollow?.(query)
  }

  function close() {
    opened = false
    active = -1
    changed()
  }

  function search(query: string, chosen: string | null) {
    drop()
    text = query
    if (query) recent?.add(query, chosen)
    close()
    if (options.onFollow) follow(query, true)
    else options.onSearch(query, chosen)
  }

  /** An empty box that opens starts in the page's section. */
  function startIn() {
    if (options.startKind && queryOf() === '') choose(options.startKind())
  }

  function choose(next: string | null) {
    kind = next !== null && kindsNow().includes(next) ? next : null
    active = -1
    changed()
  }

  function pick(index: number) {
    if (shown.panel === 'recent') {
      const item = shown.recent[index]
      if (!item) return
      kind = item.kind && kindsNow().includes(item.kind) ? item.kind : null
      search(item.query, kind)
      return
    }
    const row = rows()[index]
    if (row === undefined) return
    const query = queryOf()
    recent?.add(query, kindOf())
    close()
    options.onOpen(row, query)
  }

  return {
    state: () => shown,
    subscribe(listener) {
      if (listeners.size === 0) unsubscribe = recent?.subscribe(recentChanged)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) unsubscribe?.()
      }
    },
    type(next) {
      recent?.start()
      if (!opened) startIn()
      text = next
      opened = true
      active = -1
      ask()
      changed()
    },
    setText(next) {
      if (next === text || (options.onFollow && next === followed)) return
      stop()
      text = next
      followed = next
      status = 'idle'
      answer = null
      active = -1
      changed()
    },
    open() {
      recent?.start()
      if (opened) return
      opened = true
      startIn()
      // The page speaks another language now: so should the suggestions.
      if (answer && asked !== (options.language ?? '')) {
        status = 'idle'
        answer = null
      }
      // Text that came with the page, or a question that was dropped: asked now.
      if (status === 'idle' && !options.onFollow) ask()
      changed()
    },
    close,
    key(event) {
      // Enter and the arrows belong to the keyboard while it composes (Chinese, Japanese, Korean).
      if (event.isComposing) return false
      const kinds = kindsNow()
      if (event.key === 'Escape') {
        // Closes the list and keeps the text: browsers would clear the field.
        if (shown.panel === null) return false
        close()
        return true
      }
      if (shown.panel === 'suggestions' && kinds.length > 0 && event.altKey && !event.ctrlKey && !event.metaKey) {
        // By the key's place: with Alt, a Mac types another character.
        const digit = Number(/^Digit([1-9])$/.exec(event.code)?.[1] ?? 0)
        if (digit < 1 || digit > kinds.length + 1) return false
        choose(kinds[digit - 2] ?? null)
        return true
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (!opened) {
          this.open()
          return true
        }
        const total = count()
        if (shown.panel === null) return false
        if (total > 0) active = event.key === 'ArrowDown' ? (active + 1) % total : active <= 0 ? total - 1 : active - 1
        byKeyboard = true
        changed()
        return true
      }
      // A Mac's delete key is Backspace, which edits text first: only in an empty box, on a search the arrows highlighted.
      // Under a mouse that rests there, one press too many would remove a search.
      const removes = event.key === 'Delete' || (event.key === 'Backspace' && text === '' && byKeyboard)
      const highlighted = removes && shown.panel === 'recent' ? shown.recent[active] : undefined
      if (highlighted) {
        this.removeRecent(highlighted.query)
        return true
      }
      if (event.key === 'Enter' && active >= 0 && active < count()) {
        pick(active)
        return true
      }
      return false
    },
    choose,
    highlight(index) {
      if (index === active) return
      active = index
      byKeyboard = false
      changed()
    },
    pick,
    submit: () => search(queryOf(), kindOf()),
    removeRecent(query) {
      active = -1
      recent?.remove(query)
      changed()
    },
    clearRecent() {
      active = -1
      recent?.clear()
      changed()
    },
    stop() {
      drop()
      close()
    },
  }
}
