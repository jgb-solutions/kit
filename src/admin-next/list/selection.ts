/**
 * Row selection on a list page (admin-patterns, pattern 3): rows picked on this page, or every row
 * that matches the list ("Select all 2,481"). Plain data, so the table, the phone rows and the bulk
 * bar share it, and the server gets `{ ids }` or `{ all: true }` with the list's query.
 */
export type Selection = {
  readonly ids: ReadonlySet<string>
  /** Every row matching the list, on every page (the ids then don't matter). */
  readonly all: boolean
}

export const noSelection: Selection = { ids: new Set(), all: false }

/** The header checkbox: none, some (mixed), the whole page, or every matching row. */
export type SelectionState = 'none' | 'some' | 'page' | 'all'

export function selectionState(selection: Selection, pageIds: readonly string[]): SelectionState {
  if (selection.all) return 'all'
  if (selection.ids.size === 0) return 'none'
  return pageIds.length > 0 && pageIds.every((id) => selection.ids.has(id)) ? 'page' : 'some'
}

/** How many rows are selected; `total` is the list's count, used once "all" is on. */
export function selectedCount(selection: Selection, total: number | undefined): number {
  return selection.all ? (total ?? selection.ids.size) : selection.ids.size
}

/** One row on or off. Leaving "all" keeps the page's other rows. */
export function toggleRow(selection: Selection, id: string, pageIds: readonly string[]): Selection {
  const ids = new Set(selection.all ? pageIds : selection.ids)
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  return { ids, all: false }
}

/**
 * Shift-click or Shift+x: every row from the last one touched (the anchor) to this one takes this
 * row's new state, as in a file manager.
 */
export function toggleRange(selection: Selection, anchor: string | undefined, id: string, pageIds: readonly string[]): Selection {
  const from = anchor === undefined ? -1 : pageIds.indexOf(anchor)
  const to = pageIds.indexOf(id)
  if (from < 0 || to < 0) return toggleRow(selection, id, pageIds)
  const on = !(selection.all || selection.ids.has(id))
  const ids = new Set(selection.all ? pageIds : selection.ids)
  for (const rowId of pageIds.slice(Math.min(from, to), Math.max(from, to) + 1)) {
    if (on) ids.add(rowId)
    else ids.delete(rowId)
  }
  return { ids, all: false }
}

/** The header checkbox: a page with anything unselected selects the page; otherwise it clears. */
export function togglePage(selection: Selection, pageIds: readonly string[]): Selection {
  const state = selectionState(selection, pageIds)
  return state === 'page' || state === 'all' ? noSelection : { ids: new Set(pageIds), all: false }
}

export function isSelected(selection: Selection, id: string): boolean {
  return selection.all || selection.ids.has(id)
}
