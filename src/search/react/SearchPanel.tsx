import { Fragment, useRef, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import type { SearchBox, SearchState } from '../../search'
import type { SearchBoxProps } from './props'

export type SearchPanelProps<Row, Extra> = SearchBoxProps<Row, Extra> & {
  box: SearchBox<Row, Extra>
  state: SearchState<Row, Extra>
  listId: string
  focus: () => void
}

/** For screen readers only. Set by a script, so a strict Content-Security-Policy allows it. */
const READ_OUT: CSSProperties = {
  position: 'absolute',
  overflow: 'hidden',
  width: 1,
  height: 1,
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
}

/** A plain press is handled here; with a modifier key, the link opens a tab as links do. */
function press(event: MouseEvent, action: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  action()
}

/** What hangs under the search box: recent searches, or the filters, the suggestions by kind and "See all". */
export function SearchPanel<Row, Extra>(props: SearchPanelProps<Row, Extra>) {
  const { state: now } = props
  return now.panel === 'recent' ? <Recent {...props} /> : now.panel === 'suggestions' ? <Suggestions {...props} /> : null
}

function Recent<Row, Extra>({
  box,
  state: now,
  listId,
  text,
  kinds = [],
  icon,
  recentIcon,
  searchHref,
  focus,
}: SearchPanelProps<Row, Extra>) {
  const known = (kind: string | undefined) => kinds.find((option) => option.kind === kind)
  const remove = (query: string) => {
    box.removeRecent(query)
    focus()
  }
  return (
    <>
      <div data-slot="search-head">
        <p data-slot="search-heading">
          {recentIcon}
          {text.recent}
        </p>
        <button
          type="button"
          data-slot="search-clear"
          onClick={() => {
            box.clearRecent()
            focus()
          }}
        >
          {text.clear}
        </button>
      </div>
      {/* On each search, not on the list: screen readers read it where the arrows are. */}
      <span id={`${listId}-remove`} hidden>
        {text.removeHint}
      </span>
      <ul id={listId} role="listbox" aria-label={text.recent} data-slot="search-list">
        {now.recent.map((item, index) => (
          <li
            key={item.query}
            role="presentation"
            data-slot="search-item"
            data-active={index === now.active || undefined}
            onMouseMove={() => box.highlight(index)}
          >
            <a
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === now.active}
              aria-describedby={`${listId}-remove`}
              href={searchHref(item.query, known(item.kind)?.kind ?? null)}
              tabIndex={-1}
              data-slot="search-recent"
              onClick={(event) => press(event, () => box.pick(index))}
            >
              <svg
                data-slot="search-mark"
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
                <path d="M12 7v5l3 2" />
              </svg>
              <span data-slot="search-term">{item.query}</span>
              {kinds.length > 1 && item.kind && known(item.kind) && (
                <small data-slot="search-term-kind">
                  {icon?.(item.kind)}
                  {known(item.kind)?.label}
                </small>
              )}
            </a>
            {/* For a pointer: a list of options can't hold buttons. The keyboard has Delete, a screen reader the ones below. */}
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              title={text.remove(item.query)}
              data-slot="search-remove"
              onClick={() => remove(item.query)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
      {/* For a screen reader on a phone, which has no Delete key. Not in the Tab order. */}
      <div style={READ_OUT}>
        {now.recent.map((item) => (
          <button key={item.query} type="button" tabIndex={-1} onClick={() => remove(item.query)}>
            {text.remove(item.query)}
          </button>
        ))}
      </div>
    </>
  )
}

function Suggestions<Row, Extra>({
  box,
  state: now,
  listId,
  text,
  kinds = [],
  icon,
  allIcon,
  row,
  rowHref,
  rowKey,
  rowLabel,
  before,
  after,
  announce,
  allText,
  searchHref,
  allHref = searchHref,
  go,
  recent,
}: SearchPanelProps<Row, Extra>) {
  const headed = kinds.length > 1
  const filters = headed ? [{ kind: null, label: text.all }, ...kinds] : []
  const headingOf = (kind: string) => {
    const option = kinds.find((one) => one.kind === kind)
    return option?.heading ?? option?.label ?? kind
  }
  const leave = () => {
    recent?.add(now.query, now.kind)
    box.close()
  }
  const moment = { query: now.query, extra: now.extra, leave }

  const chips = useRef<HTMLDivElement>(null)
  function onChipKey(event: KeyboardEvent, index: number) {
    const { key, code, altKey, ctrlKey, metaKey } = event
    if (altKey) {
      if (box.key({ key, code, altKey, ctrlKey, metaKey })) event.preventDefault()
      return
    }
    const last = filters.length - 1
    const next = { Home: 0, End: last, ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1 }[key]
    const chosen = next === undefined ? undefined : filters[next]
    if (next === undefined || !chosen) return
    event.preventDefault()
    box.choose(chosen.kind)
    chips.current?.querySelectorAll('button')[next]?.focus()
  }

  const options = (rows: readonly Row[], start: number) =>
    rows.map((item, place) => {
      const index = start + place
      return (
        <li
          key={`${rowKey(item)} ${place}`}
          role="presentation"
          data-slot="search-item"
          data-active={index === now.active || undefined}
          onMouseMove={() => box.highlight(index)}
        >
          <a
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === now.active}
            aria-label={rowLabel?.(item)}
            href={rowHref(item)}
            tabIndex={-1}
            data-slot="search-row"
            onClick={(event) => press(event, () => box.pick(index))}
          >
            {row(item)}
          </a>
        </li>
      )
    })
  /** Where each group's first row is among all rows. */
  const startOf = (group: number) => now.groups.slice(0, group).reduce((sum, { rows }) => sum + rows.length, 0)

  return (
    <>
      {filters.length > 0 && now.found && (
        <div ref={chips} role="radiogroup" aria-label={text.show} data-slot="search-kinds">
          {filters.map((option, index) => (
            <button
              key={option.kind}
              type="button"
              role="radio"
              aria-checked={option.kind === now.kind}
              aria-keyshortcuts={`Alt+${index + 1}`}
              tabIndex={option.kind === now.kind ? 0 : -1}
              data-slot="search-kind"
              onClick={() => box.choose(option.kind)}
              onKeyDown={(event) => onChipKey(event, index)}
            >
              {icon?.(option.kind ?? 'all')}
              {option.label}
            </button>
          ))}
        </div>
      )}
      {now.found && before?.(moment)}
      <ul id={listId} role="listbox" aria-label={text.suggestions} data-slot="search-list">
        {now.groups.map((group, index) =>
          headed ? (
            <li key={index} role="presentation">
              <ul role="group" aria-label={headingOf(group.kind)} data-slot="search-group">
                <li role="presentation" aria-hidden="true" data-slot="search-heading">
                  {icon?.(group.kind)}
                  {headingOf(group.kind)}
                </li>
                {options(group.rows, startOf(index))}
              </ul>
            </li>
          ) : (
            <Fragment key={index}>{options(group.rows, startOf(index))}</Fragment>
          ),
        )}
      </ul>
      {now.found && after?.(moment)}
      <div aria-live="polite" data-slot="search-foot">
        {now.found ? (
          <>
            {announce && now.extra !== undefined && <span data-slot="search-announce">{announce(now.extra)}</span>}
            {now.groups.length === 0 && <p data-slot="search-message">{text.noneOfKind}</p>}
            <a
              href={allHref(now.query, now.kind)}
              data-slot="search-all"
              onClick={(event) =>
                press(event, () => {
                  leave()
                  go(allHref(now.query, now.kind))
                })
              }
            >
              {allText ? allText(now.query, now.extra) : text.seeAll(now.query)}
              {allIcon}
            </a>
          </>
        ) : (
          <p data-slot="search-message">
            {now.status === 'error' ? text.unavailable : now.status === 'done' ? text.none(now.query) : text.searching}
          </p>
        )}
      </div>
    </>
  )
}
