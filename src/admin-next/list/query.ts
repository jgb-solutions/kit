/**
 * A list page's state, kept in the URL (admin-patterns, pattern 3): the saved view, the search, the
 * filters, the sort and the keyset cursor. Back and Forward work, a link shares the exact list, and
 * the server reads the same values. Defaults are left out of the URL, so a plain list has a plain URL.
 */

export type SortDirection = 'asc' | 'desc'

export type ListFilterSpec = {
  key: string
  /**
   * The values the filter accepts; anything else in the URL is dropped. No commas: several values
   * share one URL parameter, joined by commas (`?status=active,banned`), so parseListQuery throws on
   * a spec whose option holds one.
   */
  options: readonly string[]
  /** Several values at once (status: active or suspended), or one. */
  multiple?: boolean | undefined
}

export type ListSpec = {
  /** The views (tabs), first is the default ("all"). */
  views?: readonly string[] | undefined
  filters?: readonly ListFilterSpec[] | undefined
  /** The sortable keys, at least one; the first is the default. */
  sorts: readonly [string, ...string[]]
  defaultDirection?: SortDirection | undefined
  /** The longest search kept (longer text is cut). */
  maxSearch?: number | undefined
}

export type ListQuery = {
  view: string | undefined
  search: string
  filters: Readonly<Record<string, readonly string[]>>
  sort: { key: string; direction: SortDirection }
  /** Keyset paging: the opaque cursor of the row to start after (or before). */
  cursor: { after: string } | { before: string } | undefined
}

const MAX_SEARCH = 200
// An opaque cursor from our own server: base64url-ish, and short.
const CURSOR = /^[A-Za-z0-9_-]{1,512}$/

/** A spec mistake, caught on the first render or test: a filter option with a comma, or no sort key. */
function checkSpec(spec: ListSpec): void {
  if (!spec.sorts.length) throw new TypeError('ListSpec.sorts needs at least one key.')
  for (const filter of spec.filters ?? [])
    for (const option of filter.options)
      if (option.includes(','))
        throw new TypeError(`ListSpec filter "${filter.key}": the option "${option}" holds a comma, which the URL uses to join values.`)
}

function defaults(spec: ListSpec): ListQuery {
  return {
    view: spec.views?.[0],
    search: '',
    filters: {},
    sort: { key: spec.sorts[0], direction: spec.defaultDirection ?? 'desc' },
    cursor: undefined,
  }
}

/** The list's state from the URL's query, every value checked against the spec. */
export function parseListQuery(params: URLSearchParams, spec: ListSpec): ListQuery {
  checkSpec(spec)
  const query = defaults(spec)
  const view = params.get('view')
  if (view && spec.views?.includes(view)) query.view = view
  query.search = (params.get('q') ?? '').trim().slice(0, spec.maxSearch ?? MAX_SEARCH)
  const filters: Record<string, string[]> = {}
  for (const filter of spec.filters ?? []) {
    const values = [...new Set(params.getAll(filter.key).flatMap((value) => value.split(',')))].filter((value) =>
      filter.options.includes(value),
    )
    const kept = filter.multiple ? values : values.slice(0, 1)
    if (kept.length) filters[filter.key] = kept
  }
  query.filters = filters
  const sort = params.get('sort')
  if (sort) {
    const [key, direction] = sort.startsWith('-') ? [sort.slice(1), 'desc' as const] : [sort, 'asc' as const]
    if (spec.sorts.includes(key)) query.sort = { key, direction }
  }
  const after = params.get('after')
  const before = params.get('before')
  if (after && CURSOR.test(after)) query.cursor = { after }
  else if (before && CURSOR.test(before)) query.cursor = { before }
  return query
}

/** The URL query for a list state, without the defaults, in a stable order ("" for the plain list). */
export function listQueryString(query: ListQuery, spec: ListSpec): string {
  const base = defaults(spec)
  const params = new URLSearchParams()
  if (query.view && query.view !== base.view) params.set('view', query.view)
  if (query.search) params.set('q', query.search)
  for (const filter of spec.filters ?? []) {
    const values = query.filters[filter.key]
    if (values?.length) params.set(filter.key, values.join(','))
  }
  if (query.sort.key !== base.sort.key || query.sort.direction !== base.sort.direction)
    params.set('sort', `${query.sort.direction === 'desc' ? '-' : ''}${query.sort.key}`)
  if (query.cursor) {
    if ('after' in query.cursor) params.set('after', query.cursor.after)
    else params.set('before', query.cursor.before)
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export type ListChange =
  | { type: 'view'; view: string }
  | { type: 'search'; search: string }
  | { type: 'filter'; key: string; values: readonly string[] }
  | { type: 'clearFilters' }
  | { type: 'sort'; key: string; direction?: SortDirection | undefined }
  | { type: 'page'; cursor: ListQuery['cursor'] }

/**
 * The state after a change. Anything but paging goes back to the first page; a new view starts with
 * no filters and no search (each view is its own saved list).
 */
export function changeList(query: ListQuery, change: ListChange, spec: ListSpec): ListQuery {
  const first = { ...query, cursor: undefined }
  switch (change.type) {
    case 'view':
      return spec.views?.includes(change.view) ? { ...defaults(spec), sort: query.sort, view: change.view } : query
    case 'search':
      return { ...first, search: change.search.trim().slice(0, spec.maxSearch ?? MAX_SEARCH) }
    case 'filter': {
      const filter = spec.filters?.find((candidate) => candidate.key === change.key)
      if (!filter) return query
      const values = [...new Set(change.values)].filter((value) => filter.options.includes(value))
      const filters = { ...query.filters }
      if (values.length) filters[change.key] = filter.multiple ? values : values.slice(0, 1)
      else delete filters[change.key]
      return { ...first, filters }
    }
    case 'clearFilters':
      return { ...first, filters: {}, search: '' }
    case 'sort': {
      if (!spec.sorts.includes(change.key)) return query
      // Choosing the sorted column again flips it.
      const direction = change.direction ?? (query.sort.key === change.key && query.sort.direction === 'asc' ? 'desc' : 'asc')
      return { ...first, sort: { key: change.key, direction } }
    }
    case 'page':
      return { ...query, cursor: change.cursor }
  }
}

/** How many filters (and the search) are on, for the "Clear all" button and the phone's Filters badge. */
export function activeFilterCount(query: ListQuery): number {
  return Object.values(query.filters).filter((values) => values.length > 0).length + (query.search ? 1 : 0)
}

/**
 * A count for a keyset list, which never counts exactly past a point: exact up to 1,000, then
 * rounded to three significant digits and marked as about ("about 31,500").
 */
export function roughCount(count: number, about: (rounded: string) => string = (rounded) => `about ${rounded}`): string {
  if (!Number.isFinite(count) || count < 0) return '0'
  const whole = Math.floor(count)
  if (whole <= 1000) return whole.toLocaleString('en-US')
  const step = 10 ** (Math.floor(Math.log10(whole)) - 2)
  return about((Math.round(whole / step) * step).toLocaleString('en-US'))
}
