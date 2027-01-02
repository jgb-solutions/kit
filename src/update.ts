/**
 * Keeps a site that is open in a tab up to date with its latest version, without interrupting anyone.
 * No framework in here: `kit/update/react` and `kit/update/svelte` connect it to a router and draw the note.
 */

export interface UpdateState {
  /** The note is on screen. */
  note: boolean
  /** The address of a page that needs the new version: it broke with this one. */
  needed: string | null
}

export interface UpdateOptions {
  /** This build's id, the same one as in the version file. */
  version: string
  /** The file with the latest build's id: `{ "version": "…" }`. */
  url?: string | undefined
  /** Whether a full page load would interrupt something: a player, a game. Text typed into a form counts by itself. */
  busy?: (() => boolean) | undefined
  /** How often a visible tab looks, in milliseconds. Five minutes. */
  every?: number | undefined
}

export interface Updates {
  state: () => UpdateState
  subscribe: (listener: () => void) => () => void
  /** Starts looking: on the timer, and when the tab comes back to the front. Returns what stops it. */
  start: () => () => void
  /** Whether a full page load would interrupt something now. */
  busy: () => boolean
  /** A page change was asked for: what broke before it is nobody's concern any more. */
  asked: () => void
  /**
   * That page change is starting, or its data is there and its page isn't drawn yet. A promise: the address is being
   * loaded in full, so draw nothing until it settles, which it does when that load didn't happen.
   */
  opening: (href: string) => Promise<void> | null
  /** The page change is over, whatever came of it. */
  opened: () => void
  /** A data answer for the page being opened came with this build id. A promise: as for `opening`. */
  answered: (version: string | null | undefined) => Promise<void> | null
  /**
   * `fetch` for the site's data, which reads each answer's id from its `x-app-version` header. A server function the server
   * no longer has (TanStack Start) counts as a new version: the page loads in full, once, or later if that would interrupt something.
   */
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  /**
   * Whether this error only says that a new version is out: a server function that is gone. Nothing to report. False
   * when a full load has changed nothing and no newer version is known: then it is an error like any other.
   */
  outdated: (error: unknown) => boolean
  /**
   * The page at this address, or the one on screen, broke. `loading`: it is being loaded in full. `back`: that would
   * interrupt something, so the page before it is coming back, with the note. False: show the error. `replace` opens the
   * page before it in place of the broken one, for when there is no step in the tab's history to take back, or when the
   * broken one was never `drawn`.
   */
  broke: (href?: string, replace?: () => void, drawn?: boolean) => Promise<'loading' | 'back' | false>
  /** The note's button. */
  update: () => void
  /** The note's close button: hidden until the next version, or until a page breaks. */
  close: () => void
}

export * from './update/text'

/** The header in which a site's data answers carry the id of the build that made them. */
export const VERSION_HEADER = 'x-app-version'

const MINUTE = 60_000
/** How long to wait for the version file. */
const PATIENCE = 10_000
/** A page still here this long after asking for a full load isn't being replaced: the load was cancelled. */
const CANCELLED = 20_000
/** Where the tab is in its history, where the browser says. */
const step = () => (globalThis as { navigation?: { currentEntry?: { index: number } | null } }).navigation?.currentEntry?.index
/** TanStack Start's words for a server function that isn't in the server's build: a 500, like any other error. */
const GONE = 'Server function info not found for '
/** Stands for the version that took a function away, when nothing says which one. */
const UNNAMED = 'unnamed'
const HIDDEN: UpdateState = { note: false, needed: null }

export function updates({ version, url = '/version.json', busy = () => false, every = 5 * MINUTE }: UpdateOptions): Updates {
  let state = HIDDEN
  const listeners = new Set<() => void>()
  /** The latest version, once it isn't this one. */
  let newer: string | null = null
  /** What the file last said. */
  let latest: string | null = null
  /** The last data from another build, older or newer. */
  let mixed: string | null = null
  /** The server no longer has a function this build calls: a new version, whatever the file says. */
  let gone = false
  /** Builds before this one: an edge can keep their data for hours, and a full load would only get it again. */
  const older = new Set<string>()
  let closed: string | null = null
  let lookedAt = -Infinity
  let looking: Promise<void> | null = null
  /** Settles if the full load under way was cancelled. */
  let leaving: Promise<void> | null = null
  /** The page being opened, how many were, and the steps of the last one drawn and of the one before the current one. */
  let target: string | null = null
  let run = 0
  let drawn: number | undefined
  let before: number | undefined
  /** A broken page sent the person back, and they haven't touched anything since: if that page breaks too, it stays. */
  let sentBack = false
  /** The same page asked twice at once gets one answer. */
  let breaking: { run: number; href: string; answer: ReturnType<Updates['broke']> } | null = null
  const typed = new Set<Element>()

  function set(next: UpdateState) {
    if (next.note === state.note && next.needed === state.needed) return
    state = next
    for (const listener of listeners) listener()
  }

  /** The version to load, if there is one. */
  const next = () => newer ?? (gone ? (mixed ?? UNNAMED) : null)

  const occupied = () => busy() || [...typed].some(holdsText)

  function look(always = false): Promise<void> {
    if (looking) return looking
    if (!always && Date.now() - lookedAt < MINUTE) return Promise.resolve()
    lookedAt = Date.now()
    // A new address each time: an edge or a browser that kept the file anyway, such as after a rollback, isn't asked.
    // A plain controller and timer: older phones and TVs have no AbortSignal.timeout, and an error here stops the page change.
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), PATIENCE)
    looking = fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store', signal: stop.signal })
      .then(async (answer) => {
        const found = answer.ok ? ((await answer.json()) as { version?: unknown } | null)?.version : null
        if (typeof found !== 'string' || !found) return
        latest = found
        newer = found === version ? null : found
      })
      // Offline, or not a version file: the next look may do better.
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer)
        looking = null
      })
    return looking
  }

  /**
   * Loads an address in full, once for each version in a tab, or once for each of its addresses when the page can't be
   * drawn otherwise: an edge that still answers with the old page must not make every page change a full load. Without
   * storage: never, so there is no loop. `gone`, for a missing function: once for this
   * build, whatever the new version is called by then, and it counts as the other two.
   */
  function load(href: string, wanted: string, once: 'tab' | 'page' | 'gone' = 'tab'): Promise<void> | null {
    if (leaving) return leaving
    const address = new URL(href, location.href)
    if (address.origin !== location.origin || !navigator.onLine) return null
    const keys: string[] = []
    if (once !== 'page') keys.push(loadKey(wanted))
    if (once !== 'tab') keys.push(loadKey(wanted, address.pathname + address.search))
    if (once === 'gone') keys.push(loadKey(UNNAMED))
    const done = keys.some(isKept)
    try {
      for (const key of keys) sessionStorage.setItem(key, '1')
    } catch {
      return null
    }
    return done ? null : go(address)
  }

  const loadKey = (wanted: string, page = '') => `kit-update:${version}:${wanted}:${page}`

  function go(address: URL): Promise<void> {
    // Assigning an address that differs by its #part only, or not at all, wouldn't load anything.
    if (address.href.split('#')[0] === location.href.split('#')[0]) {
      try {
        // For kit/update/svelte: the browser takes a step back from a reloaded page without loading anything.
        const now = step()
        if (now !== undefined) sessionStorage.setItem('kit-update:step', String(now))
      } catch {
        // No storage
      }
      location.reload()
    } else location.assign(address.href)
    return (leaving = new Promise((cancelled) =>
      setTimeout(() => {
        leaving = null
        cancelled()
      }, CANCELLED),
    ))
  }

  function tell() {
    const wanted = next()
    if (wanted && closed !== wanted) set({ note: true, needed: state.needed })
  }

  /** After a look that nobody is waiting for. */
  function settle(back: boolean) {
    // Rolled back: nothing to load any more.
    const wanted = next()
    if (!wanted) return state.needed ? undefined : set(HIDDEN)
    if (occupied()) tell()
    else if (back) void load(location.href, wanted)
  }

  /** Data came from another build: when a newer one is out, the page being opened loads in full. */
  async function open(href: string, from: string): Promise<void> {
    const at = run
    await look(true)
    // SvelteKit only says "another", whichever it was.
    if (latest === version && from !== 'another') older.add(from)
    if (!newer || at !== run) return
    if (occupied()) tell()
    else await load(href, newer, 'page')
  }

  /** The server no longer has the function that was asked for. Settles at once, unless the page is being loaded in full. */
  async function missing(from: string | null): Promise<void> {
    if (from && from !== version) mixed = from
    await look(true)
    const wanted = newer ?? mixed ?? UNNAMED
    // Still this build after a full load for it: a function that is missing for another reason, which is an error.
    gone ||= !isKept(loadKey(UNNAMED))
    if (occupied()) tell()
    else await load(target ?? location.href, wanted, 'gone')
  }

  function answered(from: string | null | undefined): Promise<void> | null {
    if (!from || from === version) return null
    if (leaving) return leaving
    mixed = from
    if (older.has(from)) return null
    // Nothing waits for data fetched ahead, or for a page that opens with the old code anyway.
    if (target !== null && !occupied()) return open(target, from)
    void look(true).then(() => settle(false))
    return null
  }

  async function broke(href: string, replace: (() => void) | undefined, onScreen: boolean): ReturnType<Updates['broke']> {
    if (leaving) return 'loading'
    const at = run
    await look(true)
    const wanted = next() ?? mixed
    // Another page is being opened already: this one is no longer anybody's concern.
    if (!wanted || at !== run) return false
    if (!occupied()) return load(href, wanted, 'page') ? 'loading' : false
    if (!next()) return false
    set({ note: true, needed: href })
    const now = step()
    const steps = !onScreen || now === undefined || before === undefined ? 0 : before - now
    if (sentBack || !(steps || replace)) return false
    sentBack = true
    if (steps) history.go(steps)
    else replace?.()
    return 'back'
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },

    start() {
      let away = false
      const stop = new AbortController()
      const on = { capture: true, signal: stop.signal }
      const returned = () => {
        if (!away || document.hidden) return
        away = false
        void look().then(() => settle(true))
      }
      document.addEventListener('visibilitychange', () => (document.hidden ? (away = true) : returned()), on)
      // Another window in front of this one. A click into a frame of the page blurs too, but the page keeps the focus.
      window.addEventListener('blur', ({ target }) => void (target === window && (away ||= !document.hasFocus())), on)
      window.addEventListener('focus', returned, on)
      window.addEventListener(
        'pageshow',
        ({ persisted }) => {
          // Kept in memory while another page was open, and back now.
          if (!persisted) return
          away = true
          leaving = null
          returned()
        },
        on,
      )
      document.addEventListener('input', ({ target }) => void (target instanceof Element && isWritten(target) && typed.add(target)), on)
      // Typed before this ran.
      for (const field of document.querySelectorAll<HTMLInputElement>(WRITTEN))
        if ('value' in field && field.value !== field.defaultValue) typed.add(field)
      for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => (sentBack = false), on)
      const timer = setInterval(() => {
        if (!document.hidden) void look().then(() => settle(false))
      }, every)
      return () => {
        clearInterval(timer)
        stop.abort()
      }
    },

    busy: occupied,

    asked() {
      run++
      before = drawn
    },

    opening(href) {
      if (leaving) return leaving
      target = href
      const wanted = next()
      if (wanted) {
        if (!occupied()) return load(href, wanted)
        tell()
      } else if (mixed && !older.has(mixed) && !occupied()) return open(href, mixed)
      else void look().then(() => settle(false))
      return null
    },

    opened() {
      target = null
      drawn = step()
    },

    answered,

    async fetch(input, init) {
      const answer = await fetch(input, init)
      const from = answer.headers.get(VERSION_HEADER)
      // Nothing was done, so this answer can wait, a POST's too.
      if (answer.status === 500 && (await saysGone(answer))) await missing(from)
      // What a POST did is done: its answer is never held back.
      else if ((init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase() !== 'GET') {
        if (from && from !== version) mixed = from
      } else await answered(from)
      return answer
    },

    outdated: (error) => error instanceof Error && error.message.startsWith(GONE) && next() !== null,

    broke(href = location.href, replace, onScreen = true) {
      if (breaking?.run === run && breaking.href === href) return breaking.answer
      const answer = broke(href, replace, onScreen).finally(() => {
        if (breaking?.answer === answer) breaking = null
      })
      breaking = { run, href, answer }
      return answer
    },

    update() {
      void go(new URL(state.needed ?? location.href, location.href))
    },

    close() {
      closed = next()
      set(HIDDEN)
    },
  }
}

// One :not() after another: Chrome 87 and older, as in TVs, refuse the whole selector when one holds a list.
const WRITTEN =
  'textarea, [contenteditable], input:not([type=search]):not([role=combobox]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden])'
/** A field whose text would be lost. A search box isn't one: it is what opens the page. */
const isWritten = (field: Element) => field.matches(WRITTEN)

function holdsText(field: Element): boolean {
  if (!field.isConnected) return false
  return Boolean('value' in field ? field.value : field.textContent)
}

/** Without storage: yes, so that nothing is done again and again. */
function isKept(key: string): boolean {
  try {
    return sessionStorage.getItem(key) !== null
  } catch {
    return true
  }
}

/** Reads a copy: the answer itself stays unread. */
async function saysGone(answer: Response): Promise<boolean> {
  try {
    return (await answer.clone().text()).includes(GONE)
  } catch {
    return false
  }
}
