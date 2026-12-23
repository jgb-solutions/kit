/**
 * A visitor's recent searches, kept in their browser only, newest first. Nothing is sent anywhere. Other tabs stay
 * in step; with storage blocked (a private window), the list lives as long as the page.
 */
export type RecentSearch = { query: string; /** The filter it was made with. */ kind?: string }

export type RecentSearches = {
  /** Empty until `start`, so that the first paint matches the server's. The same array until something changes. */
  list(): readonly RecentSearch[]
  /** Reads the browser's list, once. Call it when the page runs in a browser. */
  start(): void
  add(query: string, kind?: string | null): void
  remove(query: string): void
  clear(): void
  subscribe(listener: () => void): () => void
}

export type RecentSearchesOptions = {
  /** Where the list is kept: an app's present name keeps the lists that people already have. */
  key: string
  /** 8 unless said otherwise. */
  max?: number
  /** Filters that exist; another one is dropped from a stored search. All are kept when left out. */
  kinds?: readonly string[]
}

/** The field's own limit, also for a text that came in the page's address or from the storage. */
export const LONGEST = 100
/** A text as it is searched: trimmed, cut, and without half characters (which encodeURIComponent refuses). */
export const cleanQuery = (text: string) =>
  text
    .trim()
    .slice(0, LONGEST)
    .replace(/[\ud800-\udfff]/gu, '')
    .trim()
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** One stored search: a plain text, or `{ q, type }` when it has a filter. The visitor can edit the storage, so it's checked. */
function read(value: unknown, kinds: readonly string[] | undefined): RecentSearch | null {
  const raw = typeof value === 'object' && value !== null ? (value as { q?: unknown; type?: unknown }) : { q: value, type: undefined }
  if (typeof raw.q !== 'string') return null
  if (raw.q.trim().length > LONGEST) return null
  const query = cleanQuery(raw.q)
  if (!query) return null
  const known = typeof raw.type === 'string' && (!kinds || kinds.includes(raw.type))
  return known ? { query, kind: raw.type as string } : { query }
}

export function recentSearches({ key, max = 8, kinds }: RecentSearchesOptions): RecentSearches {
  let list: readonly RecentSearch[] = []
  let started = false
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of listeners) listener()
  }

  function stored(): readonly RecentSearch[] {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (!Array.isArray(value)) return []
      const found: RecentSearch[] = []
      for (const item of value) {
        if (found.length >= max) break
        const search = read(item, kinds)
        if (search && !found.some((other) => same(other.query, search.query))) found.push(search)
      }
      return found
    } catch {
      return []
    }
  }

  function start() {
    if (started || typeof window === 'undefined') return
    started = true
    list = stored()
    window.addEventListener('storage', (event) => {
      // A null key: the whole storage was cleared.
      if (event.key !== key && event.key !== null) return
      list = stored()
      tell()
    })
    if (list.length > 0) tell()
  }

  function write(next: readonly RecentSearch[]) {
    list = next
    try {
      localStorage.setItem(key, JSON.stringify(next.map(({ query, kind }) => (kind ? { q: query, type: kind } : query))))
    } catch {
      // Storage blocked or full: the list lives for this page only.
    }
    tell()
  }

  return {
    list: () => list,
    start,
    add(typed, kind) {
      if (typed.trim().length > LONGEST) return
      const query = cleanQuery(typed)
      if (query.length < 2) return
      start()
      write([kind ? { query, kind } : { query }, ...list.filter((item) => !same(item.query, query))].slice(0, max))
    },
    remove(query) {
      start()
      write(list.filter((item) => item.query !== query))
    },
    clear() {
      start()
      write([])
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
