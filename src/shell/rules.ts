/**
 * kit/shell's plain rules (no React, no React Native), shared by its native components and tested on
 * their own: recent searches, the match highlight in results, and the header title's room.
 */

/** How many recent searches a phone keeps. */
export const RECENT_MAX = 8
/** The longest query kept or sent (a search field's maxLength). */
export const QUERY_MAX = 100

/** Recent searches from their stored JSON: strings only, no blanks, at most RECENT_MAX. Bad JSON reads as none. */
export function parseRecent(json: string | null | undefined): string[] {
  let value: unknown = []
  try {
    value = json ? JSON.parse(json) : []
  } catch {
    return []
  }
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, RECENT_MAX)
        .map((item) => item.slice(0, QUERY_MAX))
    : []
}

/** `query` added on top, without a copy that differs only in case, at most RECENT_MAX. */
export function withRecent(list: readonly string[], query: string, max = QUERY_MAX): string[] {
  const clean = query.trim().slice(0, max)
  if (!clean) return [...list]
  const lower = clean.toLowerCase()
  return [clean, ...list.filter((item) => item.toLowerCase() !== lower)].slice(0, RECENT_MAX)
}

/** `list` without `query`. */
export const withoutRecent = (list: readonly string[], query: string): string[] => list.filter((item) => item !== query)

/** Lower case without accents, so "Télé" matches "tele". Each character maps to one, so positions line up. */
function fold(text: string): string {
  return Array.from(text, (ch) => ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().charAt(0) || ch).join('')
}

/**
 * A title split around the first match of the search, ignoring case and accents, for bold
 * highlighting in search results. No match: the whole title, unmarked.
 */
export function highlightParts(title: string, query: string): { text: string; match: boolean }[] {
  const q = fold(query.trim())
  if (!q) return [{ text: title, match: false }]
  const chars = Array.from(title)
  const at = fold(title).indexOf(q)
  if (at < 0) return [{ text: title, match: false }]
  const end = at + Array.from(q).length
  return [
    { text: chars.slice(0, at).join(''), match: false },
    { text: chars.slice(at, end).join(''), match: true },
    { text: chars.slice(end).join(''), match: false },
  ].filter((part) => part.text.length > 0)
}

/** Header buttons: 44 wide each, 8 apart (search, then the account button). */
export const HEADER_ACTIONS_WIDTH = 44 + 8 + 44 + 16

/**
 * How wide the header's title may be, so it never runs under the buttons: the screen less the left
 * side (the header's 16 dp padding, or Back's 72), the buttons, a 12 dp gap and the mark before the
 * title if there is one (30 + 10). Never under 120.
 */
export function titleRoom(screenWidth: number, { back = false, before = false, actions = HEADER_ACTIONS_WIDTH } = {}): number {
  return Math.max(120, screenWidth - (back ? 72 : 16) - actions - 12 - (before ? 40 : 0))
}

/** The filter chips fit one row at 360 dp only up to three kinds (plus All). */
export const MAX_KINDS = 3

/** Kinds for the chips: the first MAX_KINDS, each key once. */
export function chipKinds<T extends { key: string }>(kinds: readonly T[]): T[] {
  const seen = new Set<string>()
  return kinds.filter((kind) => !seen.has(kind.key) && seen.add(kind.key)).slice(0, MAX_KINDS)
}
