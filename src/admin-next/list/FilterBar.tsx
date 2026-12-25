import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Button, Input, NativeSelect } from '../../ui'
import { ArrowUpDownIcon, CloseIcon as XIcon } from '../frame/icons'
import { activeFilterCount, changeList, type ListQuery, type ListSpec, type SortDirection } from './query'
import { createSentSearches } from './sent'
import { adminListTextEn, type AdminListText } from './text'

export type ListFilter = {
  /** The filter's key in the list's spec (and the URL). */
  key: string
  label: string
  options: readonly { value: string; label: string }[]
}

export type ListSortOption = {
  /** A key from the spec's `sorts`. */
  key: string
  label: string
  /** The words for each direction ("A–Z", "Oldest first"). */
  ascending: string
  descending: string
}

export type FilterBarProps = {
  spec: ListSpec
  query: ListQuery
  onQueryChange: (query: ListQuery) => void
  filters?: readonly ListFilter[] | undefined
  sortOptions?: readonly ListSortOption[] | undefined
  /** The resource's name in the plural ("users"), for the search's name. */
  plural: string
  searchRef?: Ref<HTMLInputElement> | undefined
  /** How long typing waits before the list updates (ms). */
  searchDelay?: number | undefined
  /** Beside the search (the phone's Select button). */
  end?: ReactNode
  text?: AdminListText | undefined
}

/**
 * The list's search, filters and sort (admin-patterns, pattern 3), each change applied at once. Each
 * filter on shows as a chip that its button removes; "Clear all" removes them all. Filters use the
 * system's own select until kit/ui's popover lands (then they open in a popover, a sheet on phones).
 */
export function FilterBar({
  spec,
  query,
  onQueryChange,
  filters = [],
  sortOptions = [],
  plural,
  searchRef,
  searchDelay = 250,
  end,
  text = adminListTextEn,
}: FilterBarProps) {
  const [search, setSearch] = useState(query.search)
  const latest = useRef({ query, onQueryChange })
  latest.current = { query, onQueryChange }
  const [sent] = useState(() => createSentSearches())
  // A change from elsewhere (Back, a link) shows in the field. The answer to the field's own search never overwrites what was typed since.
  useEffect(() => {
    if (!sent.answered(query.search)) setSearch((typed) => (typed.trim() === query.search ? typed : query.search))
  }, [query.search, sent])
  const send = (next: ListQuery) => {
    if (next.search !== sent.next(latest.current.query.search)) sent.add(next.search)
    latest.current.onQueryChange(next)
  }
  const sendRef = useRef(send)
  sendRef.current = send
  // The list follows the typing, a moment after the last key.
  useEffect(() => {
    const timer = setTimeout(() => {
      const { query: current } = latest.current
      const next = changeList(current, { type: 'search', search }, spec)
      if (next.search !== sent.next(current.search)) sendRef.current(next)
    }, searchDelay)
    return () => clearTimeout(timer)
  }, [search, searchDelay, spec, sent])

  const chips = filters.flatMap((filter) =>
    (query.filters[filter.key] ?? []).map((value) => ({
      filter,
      value,
      label: `${filter.label}: ${filter.options.find((option) => option.value === value)?.label ?? value}`,
    })),
  )
  const sortWords = (option: ListSortOption, direction: SortDirection) =>
    text.sortBy(option.label, direction === 'asc' ? option.ascending : option.descending)
  const sorted = sortOptions.find((option) => option.key === query.sort.key)
  const currentSort = sorted ? sortWords(sorted, query.sort.direction) : ''
  const multiple = (key: string) => spec.filters?.find((filter) => filter.key === key)?.multiple ?? false
  const apply = (next: ListQuery) => onQueryChange(next)

  return (
    <div data-slot="admin-filter-bar">
      <div data-slot="admin-filter-controls">
        <Input
          ref={searchRef}
          type="search"
          data-slot="admin-filter-search"
          aria-label={text.search(plural)}
          aria-keyshortcuts="/"
          placeholder={text.search(plural)}
          value={search}
          maxLength={spec.maxSearch ?? 200}
          onChange={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') send(changeList(query, { type: 'search', search }, spec))
            if (event.key === 'Escape' && search) {
              event.preventDefault()
              setSearch('')
              send(changeList(query, { type: 'search', search: '' }, spec))
            }
          }}
        />
        {end}
        <div data-slot="admin-filter-menus">
          {filters.map((filter) => {
            const on = query.filters[filter.key] ?? []
            return (
              <NativeSelect
                key={filter.key}
                data-slot="admin-filter-select"
                aria-label={filter.label}
                value=""
                data-active={on.length ? '' : undefined}
                onChange={(event) => {
                  const value = event.currentTarget.value
                  if (!value) return
                  const values = multiple(filter.key) ? [...on, value] : [value]
                  apply(changeList(query, { type: 'filter', key: filter.key, values }, spec))
                }}
              >
                <option value="">{text.addFilter(filter.label)}</option>
                {filter.options.map((option) => (
                  <option key={option.value} value={option.value} disabled={on.includes(option.value)}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            )
          })}
          {sortOptions.length > 0 && (
            // Where the table stacks, the sort shows as a compact "Sort" button: the same native
            // select lies over it (invisible), so a tap opens the same options in the system's picker.
            <span data-slot="admin-sort">
              <span data-slot="admin-sort-face" aria-hidden="true">
                <ArrowUpDownIcon />
                {text.sort}
              </span>
              <span data-slot="admin-sort-control">
                <NativeSelect
                  data-slot="admin-filter-sort"
                  aria-label={`${text.sort}: ${currentSort}`}
                  value={`${query.sort.key}:${query.sort.direction}`}
                  onChange={(event) => {
                    const [key = '', direction] = event.currentTarget.value.split(':') as [string, SortDirection]
                    apply(changeList(query, { type: 'sort', key, direction }, spec))
                  }}
                >
                  {sortOptions.flatMap((option) =>
                    (['asc', 'desc'] as const).map((direction) => (
                      <option key={`${option.key}:${direction}`} value={`${option.key}:${direction}`}>
                        {sortWords(option, direction)}
                      </option>
                    )),
                  )}
                </NativeSelect>
              </span>
            </span>
          )}
        </div>
      </div>
      {activeFilterCount(query) > 0 && (
        <ul data-slot="admin-filter-chips" aria-label={text.filters}>
          {chips.map((chip) => (
            <FilterChip
              key={`${chip.filter.key}:${chip.value}`}
              label={chip.label}
              text={text}
              onRemove={() =>
                apply(
                  changeList(
                    query,
                    {
                      type: 'filter',
                      key: chip.filter.key,
                      values: (query.filters[chip.filter.key] ?? []).filter((value) => value !== chip.value),
                    },
                    spec,
                  ),
                )
              }
            />
          ))}
          <li>
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setSearch('')
                send(changeList(query, { type: 'clearFilters' }, spec))
              }}
            >
              {text.clearAll}
            </Button>
          </li>
        </ul>
      )}
    </div>
  )
}

/** One filter that is on: its words, and a button that takes it off (focus then moves to the next chip). */
function FilterChip({ label, text, onRemove }: { label: string; text: AdminListText; onRemove: () => void }) {
  return (
    <li data-slot="admin-filter-chip">
      <span>{label}</span>
      <button
        type="button"
        data-slot="admin-filter-chip-remove"
        aria-label={text.removeFilter(label)}
        onClick={(event) => {
          // Keep the keyboard in the chips: the next chip's button, or Clear all, takes focus.
          const item = event.currentTarget.closest('li')
          const next = item?.nextElementSibling?.querySelector('button') ?? item?.previousElementSibling?.querySelector('button')
          onRemove()
          requestAnimationFrame(() => (next instanceof HTMLElement && next.isConnected ? next.focus() : undefined))
        }}
      >
        <XIcon />
      </button>
    </li>
  )
}
