/**
 * The new admin (kit 0.9.0, in progress): the frame with sample data. `?path=/admin/users` picks the
 * page, `?scheme=dark|light` forces a scheme, `?long=1` tries long names, `?slow=600` changes the address that many ms after it was
 * asked to, as a router that waits for the page's data. Links stay in the playground.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { AdminFrame, AdminSearch, PageHeader, type AdminLink, type AdminNav } from '../src/admin-next/frame'
import { scaleCss, themeCss } from '../src/tokens'
import { adminTheme, ADMIN_THEME_SCOPE } from '../src/tokens/themes'
import { listQueryString, parseListQuery } from '../src/admin-next/list'
import { Badge, Button, VisuallyHidden, Card, CardContent, CardDescription, CardHeader, CardTitle } from '../src/ui'
import { UsersPage, usersSpec } from './admin-users'

const params = new URLSearchParams(location.search)
const scheme = params.get('scheme') === 'dark' ? 'dark' : params.get('scheme') === 'light' ? 'light' : undefined
const long = params.has('long')
const empty = params.has('empty')
const slow = Number(params.get('slow') ?? 0)
// The playground's own settings stay in the URL; the page's path and the list's query sit beside them.
const own = ['scheme', 'long', 'empty', 'slow'].flatMap((key) => (params.has(key) ? [[key, params.get(key)!]] : []))
const toPlayground = (href: string) => {
  const [path = '', search = ''] = href.split('?')
  const next = new URLSearchParams([...own, ['path', path]])
  for (const [key, value] of new URLSearchParams(search)) next.append(key, value)
  return `?${next}`
}
const fromLocation = () => {
  const current = new URLSearchParams(location.search)
  return { path: current.get('path') ?? '/admin/users', search: current }
}

// Lucide's icons (ISC licence): house, users, flag, file-text, chart-column, settings.
const icon = (...paths: string[]) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
    {paths.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
)
const icons = {
  home: icon(
    'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8',
    'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  ),
  users: icon(
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M22 21v-2a4 4 0 0 0-3-3.87',
    'M16 3.13a4 4 0 0 1 0 7.75',
    'M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  ),
  flag: icon(
    'M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528',
  ),
  file: icon('M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 9H8', 'M16 13H8', 'M16 17H8'),
  chart: icon('M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3'),
  settings: icon(
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
    'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  ),
}

const nav: AdminNav<ReactNode> = {
  main: [
    { key: 'home', label: 'Home', to: '/admin', exact: true, icon: icons.home },
    {
      key: 'users',
      label: long ? 'People who signed up for an account' : 'Users',
      to: '/admin/users',
      icon: icons.users,
      children: [
        { key: 'roles', label: 'Roles', to: '/admin/users/roles' },
        { key: 'suspended', label: 'Suspended', to: '/admin/users/suspended' },
      ],
    },
    { key: 'reports', label: 'Reports', to: '/admin/reports', icon: icons.flag, badge: 12, badgeTone: 'warning' },
    { key: 'stats', label: 'Analytics', to: '/admin/stats', icon: icons.chart },
  ],
  groups: [
    {
      key: 'content',
      label: 'Content',
      items: [
        { key: 'pages', label: 'Pages', to: '/admin/pages', icon: icons.file },
        { key: 'faq', label: 'FAQ', to: '/admin/faq', icon: icons.file, badge: 'New' },
      ],
    },
  ],
  links: [{ key: 'site', label: 'View the site', to: '/', icon: icons.home }],
  settings: { key: 'settings', label: 'Settings', to: '/admin/settings', icon: icons.settings },
}

const style = document.createElement('style')
style.textContent = [scaleCss(), themeCss(adminTheme, { scope: ADMIN_THEME_SCOPE })].join('\n')
document.head.append(style)

function App() {
  const [{ path, search }, setLocation] = useState(fromLocation)
  const [searched, setSearched] = useState(0)
  const [theme, setTheme] = useState('Light')
  useEffect(() => {
    const onPop = () => setLocation(fromLocation())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])
  const go = (href: string) => {
    const arrive = () => {
      history.pushState(null, '', toPlayground(href))
      setLocation(fromLocation())
    }
    if (slow) setTimeout(arrive, slow)
    else arrive()
  }
  // Links stay in the playground: the path and query go in the URL, the page doesn't reload.
  const link: AdminLink = ({ href, onClick, ...props }) => (
    <a
      {...props}
      href={toPlayground(href)}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        go(href)
      }}
    />
  )
  const query = parseListQuery(search, usersSpec)
  const title =
    nav.main
      .concat(nav.groups![0]!.items, [nav.settings!])
      .flatMap((item) => [item, ...(item.children ?? [])])
      .find((item) => item.to === path)?.label ?? 'Page'
  return (
    <AdminFrame
      nav={nav}
      pathname={path}
      scheme={scheme}
      brand={{
        name: long ? 'A very long example app name' : 'Example',
        href: '/admin',
        logo: <span style={{ display: 'block', width: 24, height: 24, borderRadius: 6, background: 'var(--primary)' }} />,
      }}
      search={<AdminSearch onOpen={() => setSearched((n) => n + 1)} />}
      account={
        <>
          <Button variant="ghost" size="sm" onClick={() => setTheme((now) => (now === 'Light' ? 'Dark' : 'Light'))}>
            Theme: {theme}
          </Button>
          <span data-slot="admin-topbar-name">{long ? 'a-very-long-username-that-is-cut' : 'ada'}</span>
        </>
      }
      renderLink={link}
    >
      <PageHeader
        title={title}
        backTo={path.split('/').length > 3 ? { href: '/admin/users', label: 'Users' } : undefined}
        secondaryActions={<Button variant="outline">Export</Button>}
        primaryAction={<Button>Add user</Button>}
        renderLink={link}
      />
      {path === '/admin/users' ? (
        <UsersPage
          query={query}
          onQueryChange={(next) => go(`/admin/users${listQueryString(next, usersSpec)}`)}
          renderLink={link}
          empty={empty}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>The page goes here</CardTitle>
            <CardDescription>
              Details and settings come in the next pull requests. Search opened {searched} time{searched === 1 ? '' : 's'}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {Array.from({ length: 24 }, (_, i) => (
              <p key={i}>Row {i + 1}: long enough to scroll the page, so you can see the nav stay put.</p>
            ))}
          </CardContent>
        </Card>
      )}
    </AdminFrame>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
