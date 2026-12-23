import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Button, Checkbox, Empty, EmptyActions, EmptyDescription, EmptyTitle, Skeleton, VisuallyHidden } from '../../ui'
import { editable, localLinks, plainAdminLink, type AdminLink } from '../frame/AdminFrame'
import { isLocalPath } from '../frame/nav'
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
  /**
   * Its part when the table stacks into cards (under 600 px of room): `line` is the second line,
   * `badge` sits at the card's end, `value` shows "Column: value", `hide` leaves it out. The
   * primary column is always the card's title. Default `value`.
   */
  phone?: Exclude<PhonePart, 'title'> | undefined
}

/** Where a cell goes in the stacked layout. */
export type PhonePart = 'title' | 'line' | 'badge' | 'value' | 'hide'

export type ListView = { key: string; label: string }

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
  /** The record's page: a path on this site ("/admin/users/42"); anything else is shown as text, not a link. */
  rowHref: (row: Row) => string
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
 * the table with its bulk bar (one table: it restyles into cards where it has under 600 px), the count and the pages. Every change updates the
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
  primaryColumn,
  total,
  totalExact = false,
  pageInfo,
  bulkActions = [],
  emptyState,
  renderLink: anyLink = plainAdminLink,
  text = adminListTextEn,
}: ResourceIndexProps<Row>) {
  // Row, view and page links: local paths only (a row's href comes from data).
  const renderLink = useMemo(() => localLinks(anyLink), [anyLink])
  const root = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const captionId = useId()
  // A table wider than its room scrolls sideways in a named region a keyboard can focus.
  const [scrolls, setScrolls] = useState(false)
  useEffect(() => {
    const element = wrap.current
    if (!element || typeof ResizeObserver !== 'function') return
    const measure = () => setScrolls(element.scrollWidth > element.clientWidth + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const table = element.firstElementChild
    if (table) observer.observe(table)
    return () => observer.disconnect()
  }, [])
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
    // Only a path on this site is opened: the row's own href must be one (isLocalPath), and the link
    // the app's router drew from it must stay on this origin.
    const row = shown?.find((candidate) => rowId(candidate) === event.currentTarget.dataset.rowId)
    if (!row || !isLocalPath(rowHref(row)) || new URL(link.href, location.href).origin !== location.origin) return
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
      data-has-select={selectable ? '' : undefined}
    >
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </VisuallyHidden>
      <div data-slot="admin-index-card">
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
              selectable && shown !== undefined && shown.length > 0 ? (
                <span data-slot="admin-select-toggle">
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
            <span data-slot="admin-bulk-clear">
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
            </span>
          </div>
        )}
        {/* One table for every width: below 600 px of room it restyles into cards (CSS only). */}
        <div
          ref={wrap}
          data-slot="admin-table-wrap"
          data-scrolls={scrolls ? '' : undefined}
          {...(scrolls ? { role: 'region', tabIndex: 0, 'aria-labelledby': captionId } : {})}
        >
          <table data-slot="admin-table" role="table" aria-busy={loading || refreshing || undefined}>
            <caption id={captionId}>
              <VisuallyHidden>{resource.title}</VisuallyHidden>
            </caption>
            <thead>
              <tr role="row">
                {selectable && (
                  <th scope="col" role="columnheader" data-slot="admin-select-cell">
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
                      role="columnheader"
                      data-align={column.align ?? 'start'}
                      data-primary={column.key === primary ? '' : undefined}
                      aria-sort={sorted ? (query.sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {column.sort ? (
                        <button
                          type="button"
                          data-slot="admin-sort-button"
                          onClick={() => onQueryChange(changeList(query, { type: 'sort', key: column.sort! }, spec))}
                        >
                          {column.header}
                          {/* The header's aria-sort picks which arrow shows (CSS). */}
                          <span data-slot="admin-sort-icon" data-direction="ascending">
                            <ArrowUpIcon />
                          </span>
                          <span data-slot="admin-sort-icon" data-direction="descending">
                            <ArrowDownIcon />
                          </span>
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
                  <tr key={index} role="row" data-slot="admin-skeleton-row">
                    {selectable && (
                      <td role="cell" data-slot="admin-select-cell">
                        <Skeleton data-shape="box" />
                      </td>
                    )}
                    {columns.map((column) => (
                      <td key={column.key} role="cell" data-align={column.align ?? 'start'} data-phone={phoneRole(column, primary)}>
                        <Skeleton />
                      </td>
                    ))}
                  </tr>
                ))}
              {empty && (
                <tr role="row" data-slot="admin-empty-row">
                  <td role="cell" colSpan={colSpan} data-slot="admin-empty-cell">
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
                    role="row"
                    data-row-id={id}
                    data-slot="admin-table-row"
                    data-selected={on ? '' : undefined}
                    onClick={openRow}
                    onKeyDown={rowKey}
                  >
                    {selectable && (
                      <td role="cell" data-slot="admin-select-cell">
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
                        <th
                          key={column.key}
                          scope="row"
                          role="rowheader"
                          data-align={column.align ?? 'start'}
                          data-slot="admin-primary-cell"
                          data-phone="title"
                        >
                          {renderLink({
                            href: rowHref(row),
                            'data-slot': 'admin-row-link',
                            // In Select mode a tap selects; the link stays out of the way.
                            tabIndex: selecting ? -1 : undefined,
                            onClick: (event) => {
                              if (!selecting) return
                              event.preventDefault()
                              pick(id, event.shiftKey)
                            },
                            children: column.cell(row),
                          })}
                        </th>
                      ) : (
                        <td
                          key={column.key}
                          role="cell"
                          data-align={column.align ?? 'start'}
                          data-phone={phoneRole(column, primary)}
                          data-label={column.header}
                        >
                          {column.cell(row)}
                        </td>
                      ),
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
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

/** A column's part in the stacked (card) layout; the primary column is always the title. */
function phoneRole<Row>(column: ListColumn<Row>, primary: string | undefined): PhonePart {
  return column.key === primary ? 'title' : (column.phone ?? 'value')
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
