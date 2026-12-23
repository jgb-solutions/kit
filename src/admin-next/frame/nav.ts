/**
 * The admin frame's left nav as data (admin-patterns, pattern 1): each app declares its sections,
 * and `resolveNav` marks the page being shown and opens its section. Sub-items show only while their
 * section is open; Settings sits at the bottom, apart from daily work.
 */

/**
 * A path on this site, safe to link to and open: it starts with "/", the next character isn't "/" or
 * "\\" (browsers read "//host" and "/\\host" as another site), and it holds no control characters
 * (browsers drop tabs and newlines, so "/\t/host" would become "//host"). Links the kit draws and opens
 * (nav, brand, back and pager links, list rows, views and pages) must pass it; others are drawn as text.
 */
export function isLocalPath(href: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /^\/(?![/\\])/.test(href) && !/[\u0000-\u001f\u007f]/.test(href)
}

/** A place in the admin. `to` is a path inside the app ("/admin/users"). */
export type AdminNavLink = {
  /** Stable and unique across the whole nav. */
  key: string
  label: string
  to: string
  /** Something needs attention there: a count ("12") or a short word. */
  badge?: number | string | undefined
  /** How much it asks for attention. Quiet unless said otherwise. */
  badgeTone?: 'secondary' | 'warning' | 'destructive' | undefined
  /** Current only on this exact path, never on the pages below it (the admin's home). */
  exact?: boolean | undefined
}

/** A section: a link that may hold sub-pages, shown under it while the section is open. */
export type AdminNavItem<Icon = unknown> = AdminNavLink & {
  icon?: Icon | undefined
  children?: readonly AdminNavLink[] | undefined
}

/** A titled group under the core sections ("Content", "Channels"). */
export type AdminNavGroup<Icon = unknown> = {
  key: string
  label: string
  items: readonly AdminNavItem<Icon>[]
}

export type AdminNav<Icon = unknown> = {
  /** The core sections, first in the nav. */
  main: readonly AdminNavItem<Icon>[]
  groups?: readonly AdminNavGroup<Icon>[] | undefined
  /** Ways out of the admin, after a line: the person's account, the site. Never marked as current. */
  links?: readonly Omit<AdminNavItem<Icon>, 'children'>[] | undefined
  /** Pinned to the bottom of the nav. */
  settings?: AdminNavItem<Icon> | undefined
}

export type ResolvedLink = AdminNavLink & { current: boolean }
export type ResolvedItem<Icon = unknown> = ResolvedLink & {
  icon?: Icon | undefined
  /** This section or one of its sub-pages is shown: its sub-items are visible. */
  open: boolean
  children: ResolvedLink[]
}
export type ResolvedNav<Icon = unknown> = {
  main: ResolvedItem<Icon>[]
  groups: { key: string; label: string; items: ResolvedItem<Icon>[] }[]
  links: ResolvedItem<Icon>[]
  settings: ResolvedItem<Icon> | undefined
  /** The link of the page being shown, if the nav has one. */
  current: ResolvedLink | undefined
}

/** "/admin/users/?q=a#x" → "/admin/users". */
export function normalizePath(path: string): string {
  const bare = path.replace(/[?#].*$/, '')
  const trimmed = bare.length > 1 ? bare.replace(/\/+$/, '') : bare
  return trimmed || '/'
}

/** How well `link` matches `path`: the length of its `to`, or -1. Deeper links win. */
function matchLength(link: AdminNavLink, path: string): number {
  const to = normalizePath(link.to)
  if (path === to) return to.length
  if (link.exact) return -1
  const prefix = to === '/' ? '/' : `${to}/`
  return path.startsWith(prefix) ? to.length : -1
}

function allLinks(nav: AdminNav): AdminNavLink[] {
  const sections = [...nav.main, ...(nav.groups ?? []).flatMap((group) => group.items), ...(nav.settings ? [nav.settings] : [])]
  return sections.flatMap((item) => [item, ...(item.children ?? [])])
}

/** Throws on a key used twice: React keys and the current mark would both go wrong. */
export function assertUniqueKeys(nav: AdminNav): void {
  const seen = new Set<string>()
  for (const link of [...allLinks(nav), ...(nav.links ?? [])]) {
    if (seen.has(link.key)) throw new Error(`admin nav: the key "${link.key}" is used twice`)
    seen.add(link.key)
  }
}

/**
 * The nav for the page at `pathname`: exactly one link is current (the deepest match), and the
 * section holding it is open.
 */
export function resolveNav<Icon>(nav: AdminNav<Icon>, pathname: string): ResolvedNav<Icon> {
  const path = normalizePath(pathname)
  let best: AdminNavLink | undefined
  let bestLength = -1
  for (const link of allLinks(nav)) {
    const length = matchLength(link, path)
    if (length > bestLength) {
      best = link
      bestLength = length
    }
  }
  const mark = (link: AdminNavLink): ResolvedLink => ({ ...link, current: link === best })
  const resolve = (item: AdminNavItem<Icon>): ResolvedItem<Icon> => {
    const children = (item.children ?? []).map(mark)
    const current = item === best
    return { ...item, current, open: current || children.some((child) => child.current), children }
  }
  const main = nav.main.map(resolve)
  const groups = (nav.groups ?? []).map((group) => ({ key: group.key, label: group.label, items: group.items.map(resolve) }))
  const settings = nav.settings ? resolve(nav.settings) : undefined
  const links = (nav.links ?? []).map((item) => ({ ...item, current: false, open: false, children: [] }))
  return { main, groups, links, settings, current: best ? mark(best) : undefined }
}

/** A badge as the nav shows it: "2,481", "99+" past 99 when `compact`; words as given. */
export function formatBadge(badge: number | string, { compact = false }: { compact?: boolean } = {}): string {
  if (typeof badge !== 'number') return badge
  if (compact && badge > 99) return '99+'
  return badge.toLocaleString('en-US')
}
