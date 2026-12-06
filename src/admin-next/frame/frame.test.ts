import { describe, expect, test } from 'bun:test'
import { drawerOpen, frameMode, NAV_DRAWER_BELOW } from './layout'
import { assertUniqueKeys, formatBadge, isLocalPath, normalizePath, resolveNav, type AdminNav } from './nav'

const nav: AdminNav<string> = {
  main: [
    { key: 'home', label: 'Home', to: '/admin', exact: true, icon: 'house' },
    {
      key: 'users',
      label: 'Users',
      to: '/admin/users',
      badge: 3,
      children: [
        { key: 'roles', label: 'Roles', to: '/admin/users/roles' },
        { key: 'banned', label: 'Suspended', to: '/admin/users/suspended' },
      ],
    },
    { key: 'pages', label: 'Pages', to: '/admin/pages' },
  ],
  groups: [{ key: 'content', label: 'Content', items: [{ key: 'faq', label: 'FAQ', to: '/admin/content/faq' }] }],
  settings: { key: 'settings', label: 'Settings', to: '/admin/settings' },
}

const currentKey = (path: string) => resolveNav(nav, path).current?.key

describe('admin frame nav', () => {
  test('marks the deepest match as current, and only one link', () => {
    expect(currentKey('/admin')).toBe('home')
    expect(currentKey('/admin/users')).toBe('users')
    expect(currentKey('/admin/users/42')).toBe('users')
    expect(currentKey('/admin/users/roles')).toBe('roles')
    expect(currentKey('/admin/users/roles/editor')).toBe('roles')
    expect(currentKey('/admin/settings/general')).toBe('settings')
    expect(currentKey('/admin/content/faq/3')).toBe('faq')
    const resolved = resolveNav(nav, '/admin/users/roles')
    const marked = [...resolved.main, ...resolved.groups.flatMap((g) => g.items), resolved.settings!]
      .flatMap((item) => [item, ...item.children])
      .filter((link) => link.current)
    expect(marked.map((link) => link.key)).toEqual(['roles'])
  })

  test('the home link is current only on its own path', () => {
    expect(currentKey('/admin/unknown')).toBeUndefined()
    expect(currentKey('/elsewhere')).toBeUndefined()
  })

  test('a section is open while it or one of its sub-pages is shown', () => {
    const users = (path: string) => resolveNav(nav, path).main.find((item) => item.key === 'users')!
    expect(users('/admin').open).toBe(false)
    expect(users('/admin/users').open).toBe(true)
    expect(users('/admin/users/suspended').open).toBe(true)
    expect(users('/admin/users/suspended').current).toBe(false)
  })

  test('a link must match on a path boundary, and query, hash and trailing slashes are ignored', () => {
    expect(currentKey('/admin/usersettings')).toBeUndefined()
    expect(currentKey('/admin/users/?q=ada#top')).toBe('users')
    expect(normalizePath('/admin/users//')).toBe('/admin/users')
    expect(normalizePath('/')).toBe('/')
    expect(normalizePath('?x')).toBe('/')
  })

  test('keeps icons and badges, and words badges', () => {
    const resolved = resolveNav(nav, '/admin')
    expect(resolved.main[0]!.icon).toBe('house')
    expect(resolved.main[1]!.badge).toBe(3)
    expect(formatBadge(2481)).toBe('2,481')
    expect(formatBadge(120, { compact: true })).toBe('99+')
    expect(formatBadge('New')).toBe('New')
  })

  test('refuses a key used twice', () => {
    expect(() => assertUniqueKeys(nav)).not.toThrow()
    expect(() =>
      assertUniqueKeys({ main: [{ key: 'a', label: 'A', to: '/a', children: [{ key: 'a', label: 'B', to: '/a/b' }] }] }),
    ).toThrow('"a"')
  })
})

describe('admin frame layout', () => {
  test('the nav is a column from the breakpoint up, a drawer below it', () => {
    expect(frameMode(1440)).toBe('sidebar')
    expect(frameMode(NAV_DRAWER_BELOW)).toBe('sidebar')
    expect(frameMode(NAV_DRAWER_BELOW - 1)).toBe('drawer')
    expect(frameMode(390)).toBe('drawer')
  })

  test('the drawer opens from the menu button and closes on every way out', () => {
    expect(drawerOpen(false, 'menu')).toBe(true)
    expect(drawerOpen(true, 'menu')).toBe(false)
    for (const event of ['close', 'navigated', 'wide'] as const) expect(drawerOpen(true, event)).toBe(false)
  })
})

describe('isLocalPath', () => {
  test('a path on this site passes; another site, a scheme or a hidden slash does not', () => {
    for (const ok of ['/', '/admin', '/admin/users?view=admins&after=a1', '/admin/users#top']) expect(isLocalPath(ok), ok).toBe(true)
    for (const bad of [
      '',
      'admin',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/\n/evil.example',
      'javascript:alert(1)',
      ' /admin',
    ])
      expect(isLocalPath(bad), JSON.stringify(bad)).toBe(false)
  })
})
