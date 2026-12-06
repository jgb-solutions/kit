import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  DrawerNav,
  DrawerSection,
  NavLink,
  SiteHeader,
  SiteHeaderActions,
  SiteHeaderBrand,
  SiteHeaderNav,
  SiteHeaderSearch,
  SkipLink,
  TabBar,
  TabBarItem,
  TabBarSpacer,
} from './index'

const html = renderToStaticMarkup
const css = readFileSync('src/ui/patterns/styles/40-shell.css', 'utf8')

describe('SkipLink', () => {
  test('a real link to the content, the first thing the keyboard reaches', () => {
    expect(html(<SkipLink>Skip to the content</SkipLink>)).toBe('<a href="#content" data-slot="skip-link">Skip to the content</a>')
    expect(html(<SkipLink href="#main">Skip</SkipLink>)).toContain('href="#main"')
  })
})

describe('SiteHeader', () => {
  const markup = html(
    <SiteHeader>
      <SiteHeaderBrand render={<a href="/" />}>Nightcast</SiteHeaderBrand>
      <SiteHeaderNav aria-label="Sections">
        <NavLink href="/" current>
          Home
        </NavLink>
        <NavLink href="/live">Live</NavLink>
      </SiteHeaderNav>
      <SiteHeaderSearch>search</SiteHeaderSearch>
      <SiteHeaderActions>actions</SiteHeaderActions>
    </SiteHeader>,
  )

  test('a header landmark with a named nav inside', () => {
    expect(markup).toStartWith('<header data-slot="site-header"><a href="/" data-slot="site-header-brand">Nightcast</a>')
    expect(markup).toContain('<nav aria-label="Sections" data-slot="site-header-nav">')
  })

  test('the current section says so to screen readers, the others say nothing', () => {
    expect(markup).toContain('<a href="/" data-slot="nav-link" aria-current="page">Home</a>')
    expect(markup).toContain('<a href="/live" data-slot="nav-link">Live</a>')
  })

  test('sticky, and clear of a phone’s notch', () => {
    expect(css).toMatch(/\[data-slot='site-header'\]\) \{[^}]*position: sticky/)
    expect(css).toContain('env(safe-area-inset-top, 0px)')
  })
})

describe('TabBar', () => {
  const markup = html(
    <TabBar aria-label="Sections">
      <TabBarItem render={<a href="/" />} icon={<svg />} current>
        Home
      </TabBarItem>
      <TabBarItem href="/live" icon={<svg />}>
        Live
      </TabBarItem>
    </TabBar>,
  )

  test('a named nav holding a real list of links', () => {
    expect(markup).toStartWith('<nav aria-label="Sections" data-slot="tab-bar"><ul data-slot="tab-bar-list">')
    expect(markup.match(/<li data-slot="tab-bar-cell">/g)).toHaveLength(2)
  })

  test('each item is a link with a visible label; the icon is decoration', () => {
    expect(markup).toContain(
      '<a href="/" data-slot="tab-bar-item" aria-current="page"><span data-slot="tab-bar-icon" aria-hidden="true"><svg></svg></span><span data-slot="tab-bar-label">Home</span></a>',
    )
    expect(markup).toContain('<a href="/live" data-slot="tab-bar-item"><span')
  })

  test('fixed to the bottom on phones, clear of the home indicator, and gone on wide screens with its spacer', () => {
    expect(css).toMatch(/\[data-slot='tab-bar'\]\) \{[^}]*position: fixed/)
    expect(css).toContain('env(safe-area-inset-bottom, 0px)')
    expect(css).toMatch(
      /@media \(width >= 48rem\) \{\s*:where\(\[data-slot='tab-bar'\], \[data-slot='tab-bar-spacer'\]\) \{\s*display: none/,
    )
    expect(html(<TabBarSpacer />)).toBe('<div data-slot="tab-bar-spacer" aria-hidden="true"></div>')
  })

  test('the label is 12 px and the current item differs by more than colour', () => {
    expect(css).toMatch(/\[data-slot='tab-bar-item'\]\) \{[^}]*font-size: var\(--font-size-xs\)/)
    expect(css).toMatch(/\[data-slot='tab-bar-item'\]\[aria-current='page'\]\) \{[^}]*font-weight: 600/)
  })
})

describe('DrawerNav', () => {
  test('groups of links, each with an optional heading', () => {
    const markup = html(
      <DrawerNav aria-label="More">
        <DrawerSection title="Account">
          <NavLink href="/sign-in">Sign in</NavLink>
        </DrawerSection>
        <DrawerSection>
          <NavLink href="/privacy">Privacy</NavLink>
        </DrawerSection>
      </DrawerNav>,
    )
    expect(markup).toStartWith(
      '<nav aria-label="More" data-slot="drawer-nav"><section data-slot="drawer-section"><h3 data-slot="drawer-section-title">Account</h3>',
    )
    expect(markup.match(/<h3/g)).toHaveLength(1)
  })
})
