import { useEffect, useId, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { Badge, Kbd, VisuallyHidden } from '../../ui'
import { AdminToaster } from '../feedback/toast'
import { CloseIcon, MenuIcon, SearchIcon } from './icons'
import { drawerOpen, SIDEBAR_QUERY, type DrawerEvent } from './layout'
import { formatBadge, isLocalPath, resolveNav, type AdminNav, type ResolvedItem, type ResolvedLink } from './nav'
import { adminFrameTextEn, type AdminFrameText } from './text'

/**
 * How links are drawn, so any router works: TanStack's <Link>, or a plain <a> (the default). The
 * props always hold `href` (a path the app gave the kit), `data-slot`, and `aria-current` on the page shown.
 */
export type AdminLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; 'data-slot': string; children: ReactNode }
export type AdminLink = (props: AdminLinkProps) => ReactNode
export const plainAdminLink: AdminLink = (props) => <a {...props} />

/**
 * `renderLink` for local paths only (isLocalPath): any other href is drawn as plain text, so a value
 * from data can never make the admin link or navigate to another site.
 */
export function localLinks(renderLink: AdminLink): AdminLink {
  // A disabled link that keeps its name, as the record pager draws a missing record.
  return (props) =>
    isLocalPath(props.href) ? (
      renderLink(props)
    ) : (
      <span data-slot={props['data-slot']} role="link" aria-disabled="true" aria-label={props['aria-label']} title={props.title}>
        {props.children}
      </span>
    )
}

export type AdminBrand = {
  name: string
  /** A small mark before the name (an <img> or an SVG, 24 px). Decorative: the name is written. */
  logo?: ReactNode
  /** The admin's home. */
  href: string
}

export type AdminFrameProps = {
  nav: AdminNav<ReactNode>
  /** The page being shown: marks the current nav item and closes the drawer when it changes. */
  pathname: string
  brand: AdminBrand
  /** The top bar's search (usually `<AdminSearch>`). */
  search?: ReactNode
  /**
   * The right side of the top bar, for the app's own: a theme switch, the account menu, the person's name
   * (`<span data-slot="admin-topbar-name">`, cut when it's too long). kit/ui's components take the bar's colours there.
   */
  account?: ReactNode
  /**
   * False when `data-kit-theme="admin"` (and a saved `data-theme`) is already on the page's root: the frame then follows it,
   * instead of the device.
   */
  themed?: boolean | undefined
  /** Force a scheme; by default the frame follows the device. Without `themed`, the page's root says it. */
  scheme?: 'light' | 'dark' | undefined
  text?: AdminFrameText
  renderLink?: AdminLink
  children: ReactNode
}

/**
 * The admin's frame (admin-patterns, pattern 1): a top bar, the nav in a column on wide screens and in
 * a drawer behind the menu button below 1040 px, and the page. The nav never scrolls with the page.
 * The admin theme applies inside it only, so the app's public pages keep their own.
 */
export function AdminFrame({
  nav,
  pathname,
  brand,
  search,
  account,
  scheme,
  themed = true,
  text = adminFrameTextEn,
  renderLink: anyLink = plainAdminLink,
  children,
}: AdminFrameProps) {
  const renderLink = localLinks(anyLink)
  const resolved = resolveNav(nav, pathname)
  const [open, setOpen] = useState(false)
  const send = (event: DrawerEvent) => setOpen((now) => drawerOpen(now, event))
  const drawerId = useId()
  const mainId = 'admin-main'

  // A new page closes the drawer.
  const shown = useRef(pathname)
  useEffect(() => {
    if (shown.current !== pathname) send('navigated')
    shown.current = pathname
  }, [pathname])

  // Growing past the breakpoint turns the drawer back into the column.
  useEffect(() => {
    const wide = window.matchMedia(SIDEBAR_QUERY)
    const onChange = () => wide.matches && send('wide')
    wide.addEventListener('change', onChange)
    return () => wide.removeEventListener('change', onChange)
  }, [])

  return (
    <div data-slot="admin-frame" data-kit-theme={themed ? 'admin' : undefined} data-density="compact" data-theme={scheme}>
      <a data-slot="admin-skip" href={`#${mainId}`}>
        {text.skip}
      </a>
      <header data-slot="admin-topbar">
        <button
          type="button"
          data-slot="admin-menu-button"
          aria-label={text.menu}
          aria-expanded={open}
          aria-controls={drawerId}
          onClick={() => send('menu')}
        >
          <MenuIcon />
        </button>
        {renderLink({
          href: brand.href,
          'data-slot': 'admin-brand',
          children: (
            <>
              {brand.logo && <span data-slot="admin-brand-logo">{brand.logo}</span>}
              <span data-slot="admin-brand-name">{brand.name}</span>
            </>
          ),
        })}
        <div data-slot="admin-topbar-search">{search}</div>
        <div data-slot="admin-topbar-end">{account}</div>
      </header>
      <div data-slot="admin-body">
        <nav data-slot="admin-nav" aria-label={text.navigation}>
          <NavContent nav={resolved} text={text} renderLink={renderLink} />
        </nav>
        <AdminDrawer id={drawerId} open={open} onClose={() => send('close')} label={text.navigation} closeLabel={text.closeMenu}>
          <NavContent nav={resolved} text={text} renderLink={renderLink} onNavigate={() => send('navigated')} />
        </AdminDrawer>
        <main data-slot="admin-main" id={mainId} tabIndex={-1}>
          <AdminToaster label={text.notifications} dismiss={text.dismiss}>
            {children}
          </AdminToaster>
        </main>
      </div>
    </div>
  )
}

/**
 * The nav drawer, on the native <dialog>: modal, so focus stays inside, Esc closes it, and the
 * browser puts focus back on the menu button. Its content renders only while open, so the nav isn't
 * in the page twice.
 */
function AdminDrawer({
  id,
  open,
  onClose,
  label,
  closeLabel,
  children,
}: {
  id: string
  open: boolean
  onClose: () => void
  label: string
  closeLabel: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      id={id}
      data-slot="admin-drawer"
      aria-label={label}
      onClose={onClose}
      // A press on the scrim (the dialog itself, outside its panel) closes it.
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      {open && (
        <div data-slot="admin-drawer-panel">
          <button type="button" data-slot="admin-drawer-close" aria-label={closeLabel} onClick={onClose}>
            <CloseIcon />
          </button>
          <nav aria-label={label}>{children}</nav>
        </div>
      )}
    </dialog>
  )
}

type NavContentProps = {
  nav: ReturnType<typeof resolveNav<ReactNode>>
  text: AdminFrameText
  renderLink: AdminLink
  onNavigate?: (() => void) | undefined
}

function NavContent({ nav, text, renderLink, onNavigate }: NavContentProps) {
  const groupId = useId()
  return (
    <>
      <ul data-slot="admin-nav-list">
        {nav.main.map((item) => (
          <NavItem key={item.key} item={item} text={text} renderLink={renderLink} onNavigate={onNavigate} />
        ))}
      </ul>
      {nav.groups.map((group) => (
        <div key={group.key} data-slot="admin-nav-group">
          <p data-slot="admin-nav-group-title" id={`${groupId}-${group.key}`}>
            {group.label}
          </p>
          <ul data-slot="admin-nav-list" aria-labelledby={`${groupId}-${group.key}`}>
            {group.items.map((item) => (
              <NavItem key={item.key} item={item} text={text} renderLink={renderLink} onNavigate={onNavigate} />
            ))}
          </ul>
        </div>
      ))}
      {nav.links.length > 0 && (
        <ul data-slot="admin-nav-list" data-links="">
          {nav.links.map((item) => (
            <NavItem key={item.key} item={item} text={text} renderLink={renderLink} onNavigate={onNavigate} />
          ))}
        </ul>
      )}
      {nav.settings && (
        <ul data-slot="admin-nav-list" data-pinned="">
          <NavItem item={nav.settings} text={text} renderLink={renderLink} onNavigate={onNavigate} />
        </ul>
      )}
    </>
  )
}

function NavItem({
  item,
  text,
  renderLink,
  onNavigate,
}: {
  item: ResolvedItem<ReactNode>
  text: AdminFrameText
  renderLink: AdminLink
  onNavigate?: (() => void) | undefined
}) {
  return (
    <li data-slot="admin-nav-item" data-open={item.open ? '' : undefined}>
      <NavLink link={item} icon={item.icon ?? null} text={text} renderLink={renderLink} onNavigate={onNavigate} />
      {item.open && item.children.length > 0 && (
        <ul data-slot="admin-nav-sublist">
          {item.children.map((child) => (
            <li key={child.key}>
              <NavLink link={child} text={text} renderLink={renderLink} onNavigate={onNavigate} sub />
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function NavLink({
  link,
  icon,
  text,
  renderLink,
  onNavigate,
  sub = false,
}: {
  link: ResolvedLink
  icon?: ReactNode
  text: AdminFrameText
  renderLink: AdminLink
  onNavigate?: (() => void) | undefined
  sub?: boolean
}) {
  const badge = link.badge === undefined ? undefined : formatBadge(link.badge, { compact: true })
  return renderLink({
    href: link.to,
    'data-slot': sub ? 'admin-nav-sublink' : 'admin-nav-link',
    'aria-current': link.current ? 'page' : undefined,
    onClick: onNavigate,
    children: (
      <>
        {icon && (
          <span data-slot="admin-nav-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span data-slot="admin-nav-label">{link.label}</span>
        {badge !== undefined && (
          <span data-slot="admin-nav-badge">
            <Badge variant={link.badgeTone ?? 'secondary'}>
              {typeof link.badge === 'number' ? (
                <>
                  <span aria-hidden="true">{badge}</span>
                  <VisuallyHidden>{text.pending(formatBadge(link.badge))}</VisuallyHidden>
                </>
              ) : (
                badge
              )}
            </Badge>
          </span>
        )}
      </>
    ),
  })
}

export type AdminSearchProps = {
  /** Opens the search (the ⌘K palette, once it ships; until then the app's own search page). */
  onOpen: () => void
  text?: AdminFrameText
}

/** Typing goes to this element, so single-key shortcuts stay off. */
export function editable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/**
 * The top bar's search: a field-shaped button that opens the search, also with ⌘K (Ctrl+K) anywhere
 * and with / outside a text field. On phones it is a search icon.
 */
export function AdminSearch({ onOpen, text = adminFrameTextEn }: AdminSearchProps) {
  const latest = useRef(onOpen)
  latest.current = onOpen
  const [mac, setMac] = useState(false)
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform))
    const onKey = (event: KeyboardEvent) => {
      const palette = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey
      // A list page takes / for its own search first (it marks the event handled).
      const slash =
        event.key === '/' && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.altKey && !editable(event.target)
      if (!palette && !slash) return
      event.preventDefault()
      latest.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <button type="button" data-slot="admin-search" aria-keyshortcuts="Meta+K Control+K /" onClick={onOpen}>
      <SearchIcon />
      <span data-slot="admin-search-label">{text.search}</span>
      <span data-slot="admin-search-kbd" aria-hidden="true">
        <Kbd>{mac ? '⌘K' : 'Ctrl K'}</Kbd>
      </span>
    </button>
  )
}
