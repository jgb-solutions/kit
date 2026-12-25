import { useEffect, useState, useSyncExternalStore } from 'react'

/**
 * Where kit/shell's search gets its results. The overlay asks two things, through hooks it calls on
 * every render: the grouped results for "All" (a few of each kind), and one kind's full list, page by
 * page, for a chip. An app with TanStack Query writes these two hooks over its own queries (keeping its
 * cache); `createFetchSource` builds them from two plain async functions.
 */
export type ShellHit<K extends string = string> = {
  kind: K
  id: string
  title: string
  subtitle?: string | null | undefined
  image?: string | null | undefined
}

export type AllResults<K extends string = string> = {
  /** Hits per kind, or undefined until the first answer. The last answer stays while the next loads. */
  data: Partial<Record<K, readonly ShellHit<K>[]>> | undefined
  isFetching: boolean
  isError: boolean
  retry: () => void
}

export type ListResults<K extends string = string> = {
  /** Hits so far, or undefined until the first page. */
  hits: readonly ShellHit<K>[] | undefined
  isFetching: boolean
  isFetchingMore: boolean
  hasMore: boolean
  loadMore: () => void
  isError: boolean
  retry: () => void
}

export type SearchSource<K extends string = string> = {
  /** `enabled` is false while the field is empty or a chip is on: answer nothing then. */
  useAll: (query: string, enabled: boolean) => AllResults<K>
  /** `kind` is null (and `enabled` false) on "All". */
  useList: (kind: K | null, query: string, enabled: boolean) => ListResults<K>
}

export type FetchAll<K extends string> = (query: string, signal: AbortSignal) => Promise<Partial<Record<K, readonly ShellHit<K>[]>>>
export type FetchList<K extends string> = (
  kind: K,
  query: string,
  page: number,
  signal: AbortSignal,
) => Promise<{ hits: readonly ShellHit<K>[]; nextPage: number | null }>

type Snapshot<T> = { value: T; isFetching: boolean; isError: boolean }

/**
 * One request at a time for the grouped results: a new query aborts the one in flight, and the last
 * answer stays shown while the next loads, until that one fails: then only the error is left. Plain object (no React), so it's tested on its own.
 */
export function createAllLoader<K extends string>(fetchAll: FetchAll<K>) {
  let snapshot: Snapshot<AllResults<K>['data']> = { value: undefined, isFetching: false, isError: false }
  let controller: AbortController | null = null
  let last = ''
  const listeners = new Set<() => void>()
  const emit = (next: Partial<typeof snapshot>) => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener()
  }
  const run = (query: string) => {
    controller?.abort()
    last = query
    if (!query) {
      controller = null
      emit({ value: undefined, isFetching: false, isError: false })
      return
    }
    const mine = new AbortController()
    controller = mine
    emit({ isFetching: true, isError: false })
    fetchAll(query, mine.signal).then(
      (value) => {
        if (controller === mine) emit({ value, isFetching: false })
      },
      () => {
        if (controller === mine && !mine.signal.aborted) emit({ value: undefined, isFetching: false, isError: true })
      },
    )
  }
  return {
    run,
    retry: () => run(last),
    stop: () => controller?.abort(),
    get: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** One kind's list, page after page; a new kind or query starts over and aborts what was loading. */
export function createListLoader<K extends string>(fetchList: FetchList<K>) {
  type State = { hits: ShellHit<K>[] | undefined; next: number | null; isFetching: boolean; isFetchingMore: boolean; isError: boolean }
  let state: State = { hits: undefined, next: null, isFetching: false, isFetchingMore: false, isError: false }
  let controller: AbortController | null = null
  let current: { kind: K; query: string } | null = null
  const listeners = new Set<() => void>()
  const emit = (next: Partial<State>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const load = (page: number) => {
    if (!current) return
    const { kind, query } = current
    const mine = new AbortController()
    controller = mine
    emit(page === 1 ? { isFetching: true, isError: false } : { isFetching: true, isFetchingMore: true, isError: false })
    fetchList(kind, query, page, mine.signal).then(
      ({ hits, nextPage }) => {
        if (controller !== mine) return
        emit({
          hits: page === 1 ? [...hits] : [...(state.hits ?? []), ...hits],
          next: nextPage,
          isFetching: false,
          isFetchingMore: false,
        })
      },
      () => {
        if (controller !== mine || mine.signal.aborted) return
        // A failed first page leaves no rows: those on screen answer an earlier query. A failed next page keeps them.
        emit({ ...(page === 1 ? { hits: undefined } : {}), isFetching: false, isFetchingMore: false, isError: true })
      },
    )
  }
  return {
    start(kind: K | null, query: string) {
      controller?.abort()
      controller = null
      if (!kind || !query) {
        current = null
        emit({ hits: undefined, next: null, isFetching: false, isFetchingMore: false, isError: false })
        return
      }
      const sameKind = current?.kind === kind
      current = { kind, query }
      // A new kind clears the list; a new query on the same kind keeps it shown while the next loads.
      // Its next page goes at once: it belongs to the query before.
      emit(sameKind ? { next: null } : { hits: undefined, next: null })
      load(1)
    },
    loadMore() {
      if (state.next !== null && !state.isFetching) load(state.next)
    },
    retry() {
      if (!current) return
      if (state.hits && state.next !== null) load(state.next)
      else load(1)
    },
    stop: () => controller?.abort(),
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** A SearchSource from two async functions, for apps without a query cache. */
export function createFetchSource<K extends string>({ all, list }: { all: FetchAll<K>; list: FetchList<K> }): SearchSource<K> {
  return {
    useAll(query, enabled) {
      const [loader] = useState(() => createAllLoader(all))
      const snapshot = useSyncExternalStore(loader.subscribe, loader.get, loader.get)
      const wanted = enabled ? query : ''
      useEffect(() => loader.run(wanted), [loader, wanted])
      useEffect(() => loader.stop, [loader])
      return { data: snapshot.value, isFetching: snapshot.isFetching, isError: snapshot.isError, retry: loader.retry }
    },
    useList(kind, query, enabled) {
      const [loader] = useState(() => createListLoader(list))
      const state = useSyncExternalStore(loader.subscribe, loader.get, loader.get)
      const wantedKind = enabled ? kind : null
      useEffect(() => loader.start(wantedKind, query), [loader, wantedKind, query])
      useEffect(() => loader.stop, [loader])
      return {
        hits: state.hits,
        isFetching: state.isFetching,
        isFetchingMore: state.isFetchingMore,
        hasMore: state.next !== null,
        loadMore: loader.loadMore,
        isError: state.isError,
        retry: loader.retry,
      }
    },
  }
}
