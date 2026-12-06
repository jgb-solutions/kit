import type { ComponentProps, ReactNode } from 'react'
import { renderSlot, type RenderProp } from './render'

/**
 * The first thing the keyboard reaches: a link that jumps past the header to the page's content. Out
 * of sight until it has focus. Point it at the `id` of your `<main>` (and give that `tabIndex={-1}`).
 */
export function SkipLink({ href = '#content', ...props }: ComponentProps<'a'>) {
  return <a {...props} href={href} data-slot="skip-link" />
}

/**
 * The site's header: sticky, one row, 56 px tall on phones and 64 px from 768 px, clear of a phone's
 * notch. Compose it: SiteHeaderBrand, SiteHeaderNav (wide screens; on phones the TabBar holds the
 * sections), SiteHeaderSearch, SiteHeaderActions (language, account, the menu button).
 */
export function SiteHeader(props: ComponentProps<'header'>) {
  return <header {...props} data-slot="site-header" />
}
/** The logo and name, a link home: `render={<a href="/" />}` or your router's link. */
export function SiteHeaderBrand({ render, ...props }: ComponentProps<'a'> & { render?: RenderProp }) {
  return renderSlot(render, 'a', { ...props, 'data-slot': 'site-header-brand' })
}
/** The sections, as NavLinks. Hidden under 768 px, where the TabBar shows them. Give it an `aria-label`. */
export function SiteHeaderNav(props: ComponentProps<'nav'>) {
  return <nav {...props} data-slot="site-header-nav" />
}
/** Where the search field or its button sits; it takes the room that is left. */
export function SiteHeaderSearch(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="site-header-search" />
}
/** The buttons at the end: language, theme, account, menu. */
export function SiteHeaderActions(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="site-header-actions" />
}

export type NavLinkProps = ComponentProps<'a'> & {
  /** This is the page (or the section) the visitor is on: `aria-current="page"`, and it shows without colour alone. */
  current?: boolean
  render?: RenderProp
}
/** A link to a section, in the header's nav or the menu drawer. */
export function NavLink({ current = false, render, ...props }: NavLinkProps) {
  return renderSlot(render, 'a', { ...props, 'data-slot': 'nav-link', 'aria-current': current ? 'page' : undefined })
}

/**
 * The phone's bottom tab bar: the three to five places people go every day, always in reach of the
 * thumb. Fixed to the bottom under 768 px, clear of the home indicator; gone on wider screens, where
 * SiteHeaderNav shows the same sections. Put a TabBarSpacer at the end of the page so the bar never
 * covers content, and `viewport-fit=cover` in the viewport meta tag so the safe areas are known.
 *
 *   <TabBar aria-label="Sections">
 *     <TabBarItem render={<a href="/" />} icon={<HomeIcon />} current>Home</TabBarItem>
 *     <TabBarItem render={<a href="/live" />} icon={<LiveIcon />}>Live</TabBarItem>
 *   </TabBar>
 */
export function TabBar({ children, ...props }: ComponentProps<'nav'>) {
  return (
    <nav {...props} data-slot="tab-bar">
      <ul data-slot="tab-bar-list">{children}</ul>
    </nav>
  )
}

export type TabBarItemProps = Omit<ComponentProps<'a'>, 'children'> & {
  /** The visitor is in this section. */
  current?: boolean
  /** A 20 px icon. Decorative: the label names the item. */
  icon: ReactNode
  render?: RenderProp
  /** The visible label, short (one word where the language allows): 12 px, never hidden. */
  children: ReactNode
}
/** One place in the tab bar: an icon over its label. */
export function TabBarItem({ current = false, icon, render, children, ...props }: TabBarItemProps) {
  return (
    <li data-slot="tab-bar-cell">
      {renderSlot(render, 'a', {
        ...props,
        'data-slot': 'tab-bar-item',
        'aria-current': current ? 'page' : undefined,
        children: (
          <>
            <span data-slot="tab-bar-icon" aria-hidden="true">
              {icon}
            </span>
            <span data-slot="tab-bar-label">{children}</span>
          </>
        ),
      })}
    </li>
  )
}
/** The room the tab bar takes, at the end of the page (after the footer). Nothing on wide screens. */
export function TabBarSpacer(props: Omit<ComponentProps<'div'>, 'children'>) {
  return <div {...props} data-slot="tab-bar-spacer" aria-hidden="true" />
}

/**
 * The menu drawer's content: everything that isn't in the tab bar (account, language, theme, the
 * other sections, legal links). Put it in a `<Drawer side="end">` opened by the header's menu button.
 * Nothing is in both places.
 */
export function DrawerNav(props: ComponentProps<'nav'>) {
  return <nav {...props} data-slot="drawer-nav" />
}
export type DrawerSectionProps = Omit<ComponentProps<'section'>, 'title'> & {
  /** The group's name ("Account", "More"). Left out, the links stand alone. */
  title?: ReactNode
}
/** A group of links or controls in the menu drawer. */
export function DrawerSection({ title, children, ...props }: DrawerSectionProps) {
  return (
    <section {...props} data-slot="drawer-section">
      {title ? <h3 data-slot="drawer-section-title">{title}</h3> : null}
      {children}
    </section>
  )
}
