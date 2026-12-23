import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { AdminFrame, AdminSearch } from './AdminFrame'
import type { AdminNav } from './nav'
import { adminTheme } from '../../tokens/themes'
import { PageHeader } from './PageHeader'
import { adminFrameTextEn, adminFrameTextEs, adminFrameTextFr, adminFrameTextHt } from './text'

const nav: AdminNav<React.ReactNode> = {
  main: [
    { key: 'home', label: 'Home', to: '/admin', exact: true, icon: <svg /> },
    {
      key: 'users',
      label: 'Users',
      to: '/admin/users',
      badge: 1200,
      children: [{ key: 'roles', label: 'Roles', to: '/admin/users/roles' }],
    },
    { key: 'reports', label: 'Reports', to: '/admin/reports', badge: 'New' },
  ],
  groups: [{ key: 'content', label: 'Content', items: [{ key: 'pages', label: 'Pages', to: '/admin/pages' }] }],
  settings: { key: 'settings', label: 'Settings', to: '/admin/settings' },
}

const frame = (pathname: string) =>
  renderToStaticMarkup(
    <AdminFrame nav={nav} pathname={pathname} brand={{ name: 'Example', href: '/admin' }} search={<AdminSearch onOpen={() => {}} />}>
      <PageHeader title="Users" />
    </AdminFrame>,
  )

describe('AdminFrame', () => {
  test('one skip link to the main content, which takes focus', () => {
    const html = frame('/admin')
    expect(html.match(/data-slot="admin-skip"/g)).toHaveLength(1)
    expect(html).toContain('href="#admin-main"')
    expect(html).toContain('id="admin-main" tabindex="-1"')
    expect(html.indexOf('admin-skip')).toBeLessThan(html.indexOf('admin-topbar'))
  })

  test('the admin theme and compact density apply on the frame only', () => {
    expect(frame('/admin')).toMatch(/^<div data-slot="admin-frame" data-kit-theme="admin" data-density="compact">/)
  })

  test('exactly one link is the current page; its section opens and shows its sub-pages', () => {
    const html = frame('/admin/users/roles')
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html).toMatch(/aria-current="page"[^>]*>(<[^>]+>)*Roles/)
    expect(html).toContain('href="/admin/users/roles"')
    // Closed sections hide their sub-pages.
    expect(frame('/admin')).not.toContain('href="/admin/users/roles"')
  })

  test('the nav is in the page once (the drawer renders its copy only while open)', () => {
    const html = frame('/admin')
    expect(html.match(/href="\/admin\/settings"/g)).toHaveLength(1)
    expect(html).toContain('aria-expanded="false"')
  })

  test('badges: short for the eye, the full count for screen readers', () => {
    const html = frame('/admin')
    expect(html).toContain('<span aria-hidden="true">99+</span><span data-slot="visually-hidden">1,200 pending</span>')
    expect(html).toContain('>New</span>')
  })

  test('ways out come after a line, are never current, and keep their order', () => {
    const html = renderToStaticMarkup(
      <AdminFrame
        nav={{
          main: [{ key: 'home', label: 'Overview', to: '/admin', exact: true, badge: 2, badgeTone: 'destructive' }],
          links: [
            { key: 'me', label: 'Your account', to: '/account' },
            { key: 'site', label: 'View the site', to: '/' },
          ],
        }}
        pathname="/admin/unknown"
        brand={{ name: 'Example', href: '/admin' }}
      >
        page
      </AdminFrame>,
    )
    expect(html).toContain('data-links=""')
    expect(html).not.toContain('aria-current')
    expect(html).toContain('data-variant="destructive"')
    expect(html.indexOf('/account')).toBeLessThan(html.indexOf('View the site'))
  })

  test('themed={false}: the theme already on the page is followed', () => {
    const html = (themed?: boolean) =>
      renderToStaticMarkup(
        <AdminFrame nav={{ main: [] }} pathname="/admin" brand={{ name: 'Example', href: '/admin' }} themed={themed}>
          page
        </AdminFrame>,
      )
    expect(html()).toContain('data-kit-theme="admin"')
    expect(html(false)).not.toContain('data-kit-theme')
  })

  test('settings sits apart, pinned at the end of the nav', () => {
    const html = frame('/admin')
    expect(html).toMatch(/data-pinned=""><li[^>]*><a href="\/admin\/settings"/)
    expect(html.indexOf('/admin/settings')).toBeGreaterThan(html.indexOf('/admin/pages'))
  })

  test('the search names its shortcuts', () => {
    expect(frame('/admin')).toContain('aria-keyshortcuts="Meta+K Control+K /"')
  })
})

describe('PageHeader', () => {
  test('one h1, the back link named, the main action last', () => {
    const html = renderToStaticMarkup(
      <PageHeader
        title="Ada Lovelace"
        backTo={{ href: '/admin/users?status=active' }}
        secondaryActions={<button>Suspend</button>}
        primaryAction={<button>Save</button>}
        pagination={{ next: '/admin/users/2' }}
      />,
    )
    expect(html.match(/<h1/g)).toHaveLength(1)
    expect(html).toContain('href="/admin/users?status=active" data-slot="admin-back"><svg')
    expect(html.indexOf('Suspend')).toBeLessThan(html.indexOf('Save'))
    expect(html).toContain('aria-disabled="true" aria-label="Previous"')
    expect(html).toContain('href="/admin/users/2"')
  })
})

describe('admin frame words', () => {
  test('every language has every word', () => {
    const keys = Object.keys(adminFrameTextEn).sort()
    for (const text of [adminFrameTextFr, adminFrameTextEs, adminFrameTextHt]) {
      expect(Object.keys(text).sort()).toEqual(keys)
      expect(text.pending('3')).toContain('3')
    }
  })
})

describe('links to another site', () => {
  test('nav, brand, back and pager links that are not paths on this site are drawn as text', () => {
    const html = renderToStaticMarkup(
      <AdminFrame
        nav={{ main: [{ key: 'out', label: 'Outside', to: '//evil.example/a' }] }}
        pathname="/admin"
        brand={{ name: 'Example', href: 'https://evil.example' }}
      >
        <PageHeader title="Users" backTo={{ href: '/\\evil.example' }} pagination={{ next: 'javascript:alert(1)' }} />
      </AdminFrame>,
    )
    expect(html).not.toContain('evil.example')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('Outside')
    expect(html).toContain('Example')
  })
})

describe('the dark top bar', () => {
  test('has the dark scheme’s status colours in both schemes, and cards are flat inside the themed frame', async () => {
    const css = await Bun.file(new URL('../styles/10-frame.css', import.meta.url)).text()
    const bar = css.slice(css.indexOf(":where([data-slot='admin-topbar']) {")).split('}')[0] ?? ''
    for (const [name, value] of Object.entries(adminTheme.dark ?? {}))
      if (/^(destructive|success|warning|info)/.test(name))
        expect(bar).toContain(`--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}: ${value};`)
    expect(css).toMatch(/:where\(\[data-slot='admin-frame'\] > \*\) \{\s+--radius-card/)
  })
})
