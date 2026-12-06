import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Button, Checkbox, Empty, EmptyActions, EmptyDescription, EmptyTitle, Skeleton, VisuallyHidden } from '../../ui'
import { editable, plainAdminLink, type AdminLink } from '../frame/AdminFrame'
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon } from '../frame/icons'
import { FilterBar, type ListFilter, type ListSortOption } from './FilterBar'
import { activeFilterCount, changeList, listQueryString, roughCount, type ListQuery, type ListSpec } from './query'
import { isSelected, noSelection, selectedCount, selectionState, togglePage, toggleRange, toggleRow, type Selection } from './selection'
import { adminListTextEn, type AdminListText } from './text'

export type ListColumn<Row> = {
  key: string
  header: string
  cell: (row: Row) => ReactNode
  /** Numbers and amounts: `end` (right-aligned, tabular figures). */
  align?: 'start' | 'end' | undefined
  /** A key from the spec's `sorts`: the header becomes a sort button. */
  sort?: string | undefined
}

export type ListView = { key: string; label: string }

/** A row on a phone: the main words, a second line, a status badge, and something at the end. */
export type MobileRow = { primary: ReactNode; secondary?: ReactNode; badge?: ReactNode; end?: ReactNode }

/** What a bulk action works on: the rows picked, or every row matching the list. */
export type BulkTarget = { ids: readonly string[]; all: boolean; count: number; query: ListQuery }

export type BulkAction = {
  key: string
  label: string
  /** Outline red, as kit/ui's destructive button. Confirm it in a dialog before acting. */
  destructive?: boolean | undefined
  /**
   * Run it. Update the list at once (an optimistic update) and show a toast with Undo; the selection
   * clears when it returns.
   */
  run: (target: BulkTarget) => void
}

export type ResourceIndexProps<Row> = {
  /** The resource's name, for the search, the counts and the table's caption. */
  resource: { singular: string; plural: string; title: string }
  /** The list page's path: views and pages link to it with their query. */
  pathname: string
  spec: ListSpec
  query: ListQuery
  /**
   * A filter, the search or the sort changed. Put the new query in the URL (`listQueryString`) with
   * the router, without a reload; the data follows from the URL.
   */
  onQueryChange: (query: ListQuery) => void
  views?: readonly ListView[] | undefined
  filters?: readonly ListFilter[] | undefined
  sortOptions?: readonly ListSortOption[] | undefined
  columns: readonly ListColumn<Row>[]
  /**
   * The page's rows; `undefined` only on the first load (skeleton rows). While the next rows load,
   * keep giving the previous ones and set `refreshing` (TanStack Query: `placeholderData:
   * keepPreviousData`, then `refreshing={isPlaceholderData}`): the table never goes blank.
   */
  rows: readonly Row[] | undefined
  refreshing?: boolean | undefined
  rowId: (row: Row) => string
  /** The row's name for its checkbox ("Select Ada Lovelace"). */
  rowLabel: (row: Row) => string
  rowHref: (row: Row) => string
  rowToMobile: (row: Row) => MobileRow
  /** The column whose cell links to the record; the first by default. */
  primaryColumn?: string | undefined
  /** The list's count (exact up to 1,000, then shown as "about"). */
  total?: number | undefined
  /** The count is exact (a cheap count): shown as is, never "about". */
  totalExact?: boolean | undefined
  /** Keyset cursors of the next and previous pages. */
  pageInfo?: { next?: string | undefined; previous?: string | undefined } | undefined
  bulkActions?: readonly BulkAction[] | undefined
  /** The first-time empty state: what this list is for and its main action. */
  emptyState?: ReactNode
  renderLink?: AdminLink | undefined
  text?: AdminListText | undefined
}

/**
 * A list page (admin-patterns, pattern 3; spec items 5–8): views as tabs, the search and filters,
 * the table with its bulk bar, the phone's rows, the count and the pages. Every change updates the
 * rows in place: the previous rows stay with a thin loading bar until the new ones arrive, and pages
 * change with a view transition where the browser has one. Keyboard: / searches, j and k move between
 * rows, x (or Space on a row) selects it, Shift adds the range, Enter opens it.
 */
export function ResourceIndex<Row>({
  resource,
  pathname,
  spec,
  query,
  onQueryChange,
  views,
  filters,
  sortOptions,
  columns,
  rows,
  refreshing = false,
  rowId,
  rowLabel,
  rowHref,
  rowToMobile,
  primaryColumn,
  total,
  totalExact = false,
  pageInfo,
  bulkActions = [],
  emptyState,
  renderLink = plainAdminLink,
  text = adminListTextEn,
}: ResourceIndexProps<Row>) {
  const root = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const counted = (n: number) => (totalExact ? n.toLocaleString('en-US') : roughCount(n))
  const href = (next: ListQuery) => `${pathname}${listQueryString(next, spec)}`
  const primary = primaryColumn ?? columns[0]?.key

  // Rows on screen: new rows swap in with a view transition when only the page changed.
  const [shown, setShown] = useState(rows)
  const paged = useRef(false)
  const listKey = listQueryString({ ...query, cursor: undefined }, spec)
  const pageKey = listQueryString(query, spec)
  const lastKeys = useRef({ listKey, pageKey })
  if (lastKeys.current.pageKey !== pageKey) {
    paged.current = lastKeys.current.listKey === listKey
    lastKeys.current = { listKey, pageKey }
  }
  useEffect(() => {
    if (rows === shown) return
    if (refreshing) return
    const wasPaged = paged.current
    paged.current = false
    if (wasPaged && shown) {
      swapWithTransition(() => setShown(rows))
      const top = root.current?.getBoundingClientRect().top ?? 0
      if (top < 0) root.current?.scrollIntoView({ block: 'start' })
    } else setShown(rows)
  }, [rows, refreshing, shown])

  const pageIds = useMemo(() => (shown ?? []).map(rowId), [shown, rowId])

  // Selection: kept across pages, cleared when the list itself changes.
  const [selection, setSelection] = useState<Selection>(noSelection)
  const [selecting, setSelecting] = useState(false)
  const anchor = useRef<string | undefined>(undefined)
  useEffect(() => {
    setSelection(noSelection)
    setSelecting(false)
  }, [listKey])
  const count = selectedCount(selection, total)
  const state = selectionState(selection, pageIds)

  // One polite announcement at a time: the count after a change, then "3 selected".
  const [announcement, setAnnouncement] = useState('')
  const announcedList = useRef(listKey)
  const totalWords = total === undefined ? '' : text.results(counted(total), resource.plural, resource.singular, total)
  useEffect(() => {
    if (refreshing || announcedList.current === listKey) return
    announcedList.current = listKey
    if (totalWords) setAnnouncement(totalWords)
  }, [refreshing, listKey, totalWords])
  const lastCount = useRef(0)
  useEffect(() => {
    if (count !== lastCount.current && count > 0)
      setAnnouncement(selection.all ? text.allSelected(counted(count), resource.plural) : text.selected(counted(count)))
    lastCount.current = count
  }, [count, selection.all, text, resource.plural])

  const pick = (id: string, range: boolean) => {
    // Read the anchor now: the updater runs later, after it has moved to this row.
    const from = anchor.current
    setSelection((current) => (range ? toggleRange(current, from, id, pageIds) : toggleRow(current, id, pageIds)))
    anchor.current = id
  }

  // Keyboard: / for the list's search (before the frame's search), j/k between rows, x to select.
  useEffect(() => {
    const visibleLinks = () =>
      [...(root.current?.querySelectorAll<HTMLElement>('[data-row-id] [data-slot="admin-row-link"]') ?? [])].filter(
        (link) => link.offsetParent !== null,
      )
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || editable(event.target)) return
      if (document.querySelector('dialog[open]')) return
      if (event.key === '/') {
        event.preventDefault()
        searchRef.current?.focus()
        return
      }
      const key = event.key.toLowerCase()
      if (key !== 'j' && key !== 'k' && key !== 'x') return
      const links = visibleLinks()
      const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-row-id]')
      const index = row ? links.findIndex((link) => row.contains(link)) : -1
      if (key === 'x') {
        if (!row?.dataset.rowId || !bulkActions.length) return
        event.preventDefault()
        pick(row.dataset.rowId, event.shiftKey)
        return
      }
      const next = links[key === 'j' ? Math.min(index + 1, links.length - 1) : Math.max(index - 1, 0)]
      if (!next) return
      event.preventDefault()
      next.focus()
      next.scrollIntoView({ block: 'nearest' })
    }
    document.addEventListener('keydown', onKey, { capture: true })
    return () => document.removeEventListener('keydown', onKey, { capture: true })
  })

  // A click anywhere on a row opens it, as its link would (not on its checkbox, buttons or links,
  // nor when text was being selected).
  const openRow = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('a, button, input, select, textarea, label')) return
    if (window.getSelection()?.toString()) return
    const link = event.currentTarget.querySelector<HTMLAnchorElement>('[data-slot="admin-row-link"]')
    if (!link) return
    // While rows are selected, a click on a row adds it (as Shopify's lists do).
    if (selecting || count > 0) {
      const id = event.currentTarget.dataset.rowId
      if (id) pick(id, event.shiftKey)
      return
    }
    if (event.metaKey || event.ctrlKey) window.open(link.href, '_blank', 'noopener')
    else link.click()
  }
  // Space on a row's link selects the row (Enter still opens it).
  const rowKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== ' ' || !bulkActions.length) return
    if ((event.target as HTMLElement).dataset.slot !== 'admin-row-link') return
    event.preventDefault()
    const id = event.currentTarget.dataset.rowId
    if (id) pick(id, event.shiftKey)
  }

  const selectable = bulkActions.length > 0
  const loading = shown === undefined
  const filtered = activeFilterCount(query) > 0 || query.view !== (spec.views?.[0] ?? query.view) || query.cursor !== undefined
  const empty = shown !== undefined && shown.length === 0
  const target = (): BulkTarget => ({ ids: [...selection.ids], all: selection.all, count, query })
  const colSpan = columns.length + (selectable ? 1 : 0)
  const pageLink = (cursor: ListQuery['cursor'], label: string, icon: ReactNode) =>
    cursor ? (
      renderLink({
        href: href(changeList(query, { type: 'page', cursor }, spec)),
        'data-slot': 'admin-list-pager',
        'aria-label': label,
        title: label,
        children: icon,
      })
    ) : (
      <span data-slot="admin-list-pager" role="link" aria-disabled="true" aria-label={label}>
        {icon}
      </span>
    )

  return (
    <div
      ref={root}
      data-slot="admin-index"
      data-refreshing={refreshing ? '' : undefined}
      data-selecting={selecting || count > 0 ? '' : undefined}
    >
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </VisuallyHidden>
      {views && views.length > 1 && (
        <nav data-slot="admin-views" aria-label={text.views}>
          <ul>
            {views.map((view) => (
              <li key={view.key}>
                {renderLink({
                  href: href(changeList(query, { type: 'view', view: view.key }, spec)),
                  'data-slot': 'admin-view',
                  'aria-current': view.key === query.view ? 'page' : undefined,
                  children: view.label,
                })}
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div data-slot="admin-index-card">
        <div data-slot="admin-index-toolbar">
          <FilterBar
            spec={spec}
            query={query}
            onQueryChange={onQueryChange}
            filters={filters}
            sortOptions={sortOptions}
            plural={resource.plural}
            searchRef={searchRef}
            text={text}
            end={
              selectable && !empty ? (
                <span data-phone-only="">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={selecting}
                    onClick={() => {
                      setSelecting((on) => !on)
                      setSelection(noSelection)
                    }}
                  >
                    {selecting ? text.done : text.select}
                  </Button>
                </span>
              ) : undefined
            }
          />
        </div>
        <div data-slot="admin-list-progress" aria-hidden="true" />
        <div data-slot="admin-table-wrap">
          {selectable && count > 0 && (
            <div data-slot="admin-bulk-bar">
              <span data-slot="admin-bulk-count">
                {selection.all ? text.allSelected(counted(count), resource.plural) : text.selected(counted(count))}
              </span>
              {state === 'page' && total !== undefined && total > pageIds.length && (
                <Button variant="link" size="sm" onClick={() => setSelection({ ids: new Set(pageIds), all: true })}>
                  {text.selectAll(counted(total), resource.plural)}
                </Button>
              )}
              <span data-slot="admin-bulk-actions">
                {bulkActions.map((action) => (
                  <Button
                    key={action.key}
                    size="sm"
                    variant={action.destructive ? 'destructive' : 'outline'}
                    onClick={() => {
                      action.run(target())
                      setSelection(noSelection)
                      setSelecting(false)
                    }}
                  >
                    {action.label}
                  </Button>
                ))}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelection(noSelection)
                  setSelecting(false)
                }}
              >
                {text.clearSelection}
              </Button>
            </div>
          )}
          <table data-slot="admin-table" aria-busy={loading || refreshing || undefined}>
            <caption>
              <VisuallyHidden>{resource.title}</VisuallyHidden>
            </caption>
            <thead>
              <tr>
                {selectable && (
                  <th scope="col" data-slot="admin-select-cell">
                    <Checkbox
                      aria-label={text.selectPage}
                      checked={state === 'page' || state === 'all'}
                      ref={(input) => {
                        if (input) input.indeterminate = state === 'some'
                      }}
                      disabled={loading || empty}
                      onChange={() => {
                        setSelection((current) => togglePage(current, pageIds))
                        anchor.current = undefined
                      }}
                    />
                  </th>
                )}
                {columns.map((column) => {
                  const sorted = column.sort !== undefined && query.sort.key === column.sort
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      data-align={column.align ?? 'start'}
                      aria-sort={sorted ? (query.sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {column.sort ? (
                        <button
                          type="button"
                          data-slot="admin-sort-button"
                          data-sorted={sorted ? '' : undefined}
                          onClick={() => onQueryChange(changeList(query, { type: 'sort', key: column.sort! }, spec))}
                        >
                          {column.header}
                          {sorted && query.sort.direction === 'desc' ? <ArrowDownIcon /> : <ArrowUpIcon />}
                        </button>
                      ) : (
                        column.header
                      )}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {loading &&
                Array.from({ length: 8 }, (_, index) => (
                  <tr key={index} data-slot="admin-skeleton-row">
                    {selectable && (
                      <td data-slot="admin-select-cell">
                        <Skeleton data-shape="box" />
                      </td>
                    )}
                    {columns.map((column) => (
                      <td key={column.key} data-align={column.align ?? 'start'}>
                        <Skeleton />
                      </td>
                    ))}
                  </tr>
                ))}
              {empty && (
                <tr>
                  <td colSpan={colSpan} data-slot="admin-empty-cell">
                    {filtered || !emptyState ? (
                      <NoResults
                        text={text}
                        plural={resource.plural}
                        search={query.search}
                        onClear={() => onQueryChange(changeList(query, { type: 'clearFilters' }, spec))}
                      />
                    ) : (
                      emptyState
                    )}
                  </td>
                </tr>
              )}
              {shown?.map((row) => {
                const id = rowId(row)
                const on = isSelected(selection, id)
                return (
                  <tr
                    key={id}
                    data-row-id={id}
                    data-slot="admin-table-row"
                    data-selected={on ? '' : undefined}
                    onClick={openRow}
                    onKeyDown={rowKey}
                  >
                    {selectable && (
                      <td data-slot="admin-select-cell">
                        <Checkbox
                          aria-label={text.selectRow(rowLabel(row))}
                          checked={on}
                          onChange={() => undefined}
                          onClick={(event) => {
                            event.stopPropagation()
                            pick(id, event.shiftKey)
                          }}
                        />
                      </td>
                    )}
                    {columns.map((column) =>
                      column.key === primary ? (
                        <th key={column.key} scope="row" data-align={column.align ?? 'start'} data-slot="admin-primary-cell">
                          {renderLink({ href: rowHref(row), 'data-slot': 'admin-row-link', children: column.cell(row) })}
                        </th>
                      ) : (
                        <td key={column.key} data-align={column.align ?? 'start'}>
                          {column.cell(row)}
                        </td>
                      ),
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
          <ul data-slot="admin-list-rows" aria-label={resource.title} aria-busy={loading || refreshing || undefined}>
            {loading &&
              Array.from({ length: 8 }, (_, index) => (
                <li key={index} data-slot="admin-list-row" aria-hidden="true">
                  <span data-slot="admin-list-row-body">
                    <Skeleton data-shape="line" />
                    <Skeleton data-shape="short" />
                  </span>
                </li>
              ))}
            {shown?.map((row) => {
              const id = rowId(row)
              const on = isSelected(selection, id)
              const mobile = rowToMobile(row)
              return (
                <li
                  key={id}
                  data-slot="admin-list-row"
                  data-row-id={id}
                  data-selected={on ? '' : undefined}
                  onClick={openRow}
                  onKeyDown={rowKey}
                >
                  {selectable && (selecting || count > 0) && (
                    <Checkbox
                      aria-label={text.selectRow(rowLabel(row))}
                      checked={on}
                      onChange={() => undefined}
                      onClick={(event) => {
                        event.stopPropagation()
                        pick(id, event.shiftKey)
                      }}
                    />
                  )}
                  {renderLink({
                    href: rowHref(row),
                    'data-slot': 'admin-row-link',
                    tabIndex: selecting ? -1 : undefined,
                    onClick: (event) => {
                      if (!selecting) return
                      event.preventDefault()
                      pick(id, event.shiftKey)
                    },
                    children: (
                      <span data-slot="admin-list-row-body">
                        <span data-slot="admin-list-row-primary">{mobile.primary}</span>
                        {mobile.secondary && <span data-slot="admin-list-row-secondary">{mobile.secondary}</span>}
                      </span>
                    ),
                  })}
                  {(mobile.badge || mobile.end) && (
                    <span data-slot="admin-list-row-end">
                      {mobile.badge}
                      {mobile.end}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {empty && (
            <div data-slot="admin-list-empty">
              {filtered || !emptyState ? (
                <NoResults
                  text={text}
                  plural={resource.plural}
                  search={query.search}
                  onClear={() => onQueryChange(changeList(query, { type: 'clearFilters' }, spec))}
                />
              ) : (
                emptyState
              )}
            </div>
          )}
        </div>
        {!loading && !empty && (
          <div data-slot="admin-index-footer">
            <span data-slot="admin-index-count">{totalWords}</span>
            <span data-slot="admin-list-pages">
              {pageLink(pageInfo?.previous ? { before: pageInfo.previous } : undefined, text.previousPage, <ChevronLeftIcon />)}
              {pageLink(pageInfo?.next ? { after: pageInfo.next } : undefined, text.nextPage, <ChevronRightIcon />)}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

function NoResults({ text, plural, search, onClear }: { text: AdminListText; plural: string; search: string; onClear: () => void }) {
  return (
    <Empty>
      <EmptyTitle>{text.noResults(plural)}</EmptyTitle>
      <EmptyDescription>{search ? `${text.noResultsSearch(search)} ${text.noResultsHint}` : text.noResultsHint}</EmptyDescription>
      <EmptyActions>
        <Button variant="outline" onClick={onClear}>
          {text.clearFilters}
        </Button>
      </EmptyActions>
    </Empty>
  )
}

/** Swaps the rows inside a view transition where the browser has one and motion is welcome. */
function swapWithTransition(update: () => void) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || typeof document.startViewTransition !== 'function') return update()
  document.startViewTransition(() => flushSync(update))
}
