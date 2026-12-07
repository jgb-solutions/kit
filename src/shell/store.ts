import { useSyncExternalStore } from 'react'

/**
 * kit/shell's two small stores, one per app: the side menu's open state, and the search bar under
 * the header (whether it's open, the screen it was opened on, the text to start with, and the
 * settled query the header title shows). Stores rather than a context: the headers live in each
 * tab's stack, the menu once at the root.
 */
type Listener = () => void

function createStore<S>(initial: S) {
  let state = initial
  const listeners = new Set<Listener>()
  return {
    get: () => state,
    set(next: S) {
      if (Object.is(next, state)) return
      state = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: Listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const drawer = createStore(false)

/** Opens the side menu, closing search: the two never stack. */
export function openDrawer() {
  closeSearch()
  drawer.set(true)
}
export const closeDrawer = () => drawer.set(false)
export const isDrawerOpen = () => drawer.get()
export const useDrawerOpen = (): boolean => useSyncExternalStore(drawer.subscribe, drawer.get, drawer.get)

export type SearchState = { open: boolean; on: string | null; seed: string; query: string }
const CLOSED: SearchState = { open: false, on: null, seed: '', query: '' }
const search = createStore<SearchState>(CLOSED)

/** Opens search on the screen at `pathname`, with `seed` already typed (an old search link, say). Closes the menu. */
export function openSearch(pathname: string, seed = '') {
  closeDrawer()
  search.set({ open: true, on: pathname, seed, query: seed.trim() })
}
export function closeSearch() {
  if (search.get().open) search.set(CLOSED)
}
/**
 * Closes search when the screen it was opened on is no longer the one showing. Call it from each
 * tab stack whenever its pathname changes. `ignore`: addresses passed through on the way somewhere
 * (an old search screen that redirects and opens search itself).
 */
export function leaveScreen(pathname: string, { ignore = [] }: { ignore?: readonly string[] } = {}) {
  const state = search.get()
  if (state.open && state.on !== pathname && !ignore.includes(pathname)) closeSearch()
}
/** The query the person settled on, for the header title. */
export function setSearchQuery(query: string) {
  const state = search.get()
  if (state.query !== query) search.set({ ...state, query })
}
export const searchState = () => search.get()

const open = () => search.get().open
const query = () => search.get().query
export const useSearchOpen = (): boolean => useSyncExternalStore(search.subscribe, open, open)
export const useSearchQuery = (): string => useSyncExternalStore(search.subscribe, query, query)
