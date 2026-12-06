import { useEffect, useState, type ReactNode } from 'react'
import { AppFrame } from '../playground/app-frame'
import { OverlayButtons } from '../playground/overlay-openers'
import {
  Ads,
  Alerts,
  Badges,
  Buttons,
  Cards,
  configure,
  EmptyState,
  Forms,
  Posters,
  Report,
  Rows,
  SearchResults,
  Sharing,
  Themes,
  Tokens,
  Words,
} from '../playground/specimens'
import { LOOK_NAMES, lookOf, LOOKS, type LookName } from '../playground/ui-themes'
import {
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardLink,
  CardTitle,
  Chip,
  DialogBody,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  Field,
  FieldLabel,
  NativeSelect,
} from '../src/ui'
import { DEFAULT_PREFS, PAGES, pageOf, schemesOf, SITE, type PageId, type Prefs } from './site'

/**
 * The public showcase: the kit's own components, live, in every theme. Each page is rendered to
 * HTML at build time (scripts/build-showcase.ts) in the default theme and comes alive in the
 * browser, where the theme, the scheme and the phone-size preview can be changed.
 */

/** The theme and scheme in the address or from the last visit; the page's own <head> script already applied them. */
function readPrefs(): Prefs {
  const params = new URLSearchParams(location.search)
  let stored: { look: string | null; scheme: string | null } = { look: null, scheme: null }
  try {
    stored = { look: localStorage.getItem('kit-look'), scheme: localStorage.getItem('kit-scheme') }
  } catch {
    // Storage can be blocked: the address still works.
  }
  const look = lookOf(params.get('theme') ?? stored.look)
  const wanted = params.get('scheme') ?? stored.scheme
  const scheme = wanted === 'light' || wanted === 'dark' ? wanted : null
  return { look, scheme, phone: params.get('view') === 'phone', frame: params.get('frame') === '1' }
}

function applyPrefs({ look, scheme }: Prefs) {
  const root = document.documentElement
  root.setAttribute('data-kit-theme', look)
  if (scheme) root.setAttribute('data-theme', scheme)
  else root.removeAttribute('data-theme')
  if (look === 'admin') root.setAttribute('data-density', 'compact')
  else root.removeAttribute('data-density')
  try {
    localStorage.setItem('kit-look', look)
    if (scheme) localStorage.setItem('kit-scheme', scheme)
    else localStorage.removeItem('kit-scheme')
  } catch {
    // Storage can be blocked: the choice then lasts for this page only.
  }
}

/** The address of a page with the current choices, so a link or the phone frame shows the same thing. */
function withPrefs(path: string, prefs: Prefs, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams()
  if (prefs.look !== DEFAULT_PREFS.look) params.set('theme', prefs.look)
  if (prefs.scheme) params.set('scheme', prefs.scheme)
  for (const [key, value] of Object.entries(extra)) params.set(key, value)
  const query = params.toString()
  return query ? `${path}?${query}` : path
}

export function App({ page, version }: { page: PageId | 'not-found'; version: string }) {
  // The HTML is built in the default theme; the real choices arrive after the page comes alive.
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS)
  // The page has come alive: only then does it know its address's choices (the frame view among them).
  const [alive, setAlive] = useState(false)
  useEffect(() => {
    setPrefs(readPrefs())
    setAlive(true)
    // For the tests and the screenshots: the page answers to clicks from here on.
    document.documentElement.setAttribute('data-alive', '')
  }, [])
  const change = (next: Partial<Prefs>) => {
    const merged = { ...prefs, ...next }
    // A theme with one scheme can't be forced into the other.
    const schemes = schemesOf(merged.look)
    if (merged.scheme && !schemes[merged.scheme]) merged.scheme = null
    applyPrefs(merged)
    history.replaceState(null, '', withPrefs(location.pathname, merged, merged.phone ? { view: 'phone' } : {}))
    setPrefs(merged)
  }
  configure({ theme: prefs.look, scheme: prefs.scheme, lang: 'en', long: false })

  if (page === 'not-found') {
    return (
      <Shell prefs={prefs} change={change} version={version} current={null}>
        <header className="site-intro">
          <h1>This page doesn’t exist</h1>
          <p>The address may be mistyped, or the page has moved.</p>
          <p>
            <Button render={<a href="/" />}>Go to the overview</Button>
          </p>
        </header>
      </Shell>
    )
  }

  const info = pageOf(page)
  // The app frame page, inside one of its own frames: the invented site alone, with no showcase around it.
  if (page === 'frame' && prefs.frame) return <AppFrame brand={LOOKS[prefs.look].label} />
  const content =
    page === 'frame' ? (
      <>
        {/* Its frames load the page again in its frame view, so they wait until this page knows it isn't one. */}
        {alive && (
          <div className="site-frames">
            <iframe title="The app frame at a phone’s width" src={withPrefs(info.path, prefs, { frame: '1' })} width={390} height={720} />
            <iframe title="The app frame on a wide screen" src={withPrefs(info.path, prefs, { frame: '1' })} width={1024} height={560} />
          </div>
        )}
        <section className="demo-section" aria-labelledby="frame-parts">
          <h2 id="frame-parts">The parts</h2>
          <dl className="site-parts">
            <dt>SiteHeader</dt>
            <dd>Sticky, one row, clear of a phone’s notch: the name, the sections on a wide screen, search and the menu button.</dd>
            <dt>TabBar</dt>
            <dd>The phone’s bottom bar for the three to five sections people use every day: an icon over a label, 44 px to touch.</dd>
            <dt>DrawerNav</dt>
            <dd>What the menu button opens: account, language and the other pages. Nothing sits in both the bar and the drawer.</dd>
            <dt>SkipLink</dt>
            <dd>The keyboard’s first stop, straight to the content.</dd>
          </dl>
        </section>
      </>
    ) : (
      <Content page={page} />
    )
  return (
    <Shell prefs={prefs} change={change} version={version} current={page}>
      <header className="site-intro">
        <h1>{info.heading}</h1>
        <Intro page={page} />
      </header>
      {prefs.phone && !prefs.frame ? (
        <div className="site-phone">
          <iframe
            title={`${info.heading}, at a phone’s width`}
            src={withPrefs(info.path, prefs, { frame: '1' })}
            width={390}
            height={760}
          />
        </div>
      ) : (
        content
      )}
    </Shell>
  )
}

type ShellProps = {
  prefs: Prefs
  change: (next: Partial<Prefs>) => void
  current: PageId | null
}

/** The links to the five pages, carrying the current theme. */
function PageLinks({ prefs, current, label }: Omit<ShellProps, 'change'> & { label: string }) {
  return (
    <nav className="site-nav" aria-label={label}>
      {PAGES.map((page) => (
        <a key={page.id} href={withPrefs(page.path, prefs)} aria-current={page.id === current ? 'page' : undefined}>
          {page.nav}
        </a>
      ))}
    </nav>
  )
}

/** The theme and the scheme. `wide` adds the phone-size preview, which only a wide screen needs. */
function Controls({ prefs, change, wide }: Omit<ShellProps, 'current'> & { wide: boolean }) {
  const schemes = schemesOf(prefs.look)
  const both = schemes.light && schemes.dark
  return (
    <form className="site-controls" aria-label="How the page looks" onSubmit={(event) => event.preventDefault()}>
      <Field orientation="horizontal">
        <FieldLabel>Theme</FieldLabel>
        <NativeSelect name="theme" value={prefs.look} onChange={(event) => change({ look: event.currentTarget.value as LookName })}>
          {LOOK_NAMES.map((key) => (
            <option key={key} value={key}>
              {LOOKS[key].label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="site-chips" role="group" aria-label="Light or dark">
        <Chip selected={prefs.scheme === null} onClick={() => change({ scheme: null })}>
          Auto
        </Chip>
        <Chip selected={prefs.scheme === 'light'} disabled={!both} onClick={() => change({ scheme: 'light' })}>
          Light
        </Chip>
        <Chip selected={prefs.scheme === 'dark'} disabled={!both} onClick={() => change({ scheme: 'dark' })}>
          Dark
        </Chip>
      </div>
      {wide && (
        <Chip selected={prefs.phone} onClick={() => change({ phone: !prefs.phone })}>
          Phone size
        </Chip>
      )}
    </form>
  )
}

function Shell({ prefs, change, version, current, children }: ShellProps & { version: string; children: ReactNode }) {
  // On a narrow screen the pages and the controls live in a drawer, so the header is one row.
  const [menu, setMenu] = useState(false)
  const [menuButton, setMenuButton] = useState<HTMLButtonElement | null>(null)
  return (
    <>
      <a className="site-skip" href="#content">
        Skip to the content
      </a>
      <header className="site-header">
        <a className="site-brand" href="/">
          {SITE.name}
        </a>
        <div className="site-wide">
          <PageLinks prefs={prefs} current={current} label="Pages" />
          <Controls prefs={prefs} change={change} wide />
        </div>
        <Button
          ref={setMenuButton}
          className="site-menu-button"
          variant="outline"
          size="sm"
          aria-haspopup="dialog"
          onClick={() => setMenu(true)}
        >
          Menu
        </Button>
      </header>
      <Drawer side="end" open={menu} onOpenChange={setMenu} finalFocus={menuButton} className="site-menu">
        <DialogHeader>
          <DialogTitle>Menu</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <PageLinks prefs={prefs} current={current} label="Pages, in the menu" />
          <Controls prefs={prefs} change={change} wide={false} />
        </DialogBody>
        <DialogFooter>
          <DialogClose>Close</DialogClose>
        </DialogFooter>
      </Drawer>
      <main id="content" className="site-main" tabIndex={-1}>
        {children}
      </main>
      <footer className="site-footer">
        {/* The pages again, as plain links: they work before any script, and without one. */}
        <PageLinks prefs={prefs} current={current} label="Pages, in the footer" />
        <p>
          <code>{SITE.packageName}</code> {version}. MIT licence.
        </p>
        <p>
          <a href={SITE.repository}>Source on GitHub</a>
          <a href={SITE.npm}>Package on npm</a>
        </p>
      </footer>
    </>
  )
}

function Intro({ page }: { page: PageId }) {
  if (page === 'home')
    return (
      <p>
        A React design system in one package. The components are plain HTML elements, styled by one stylesheet from design tokens, so the
        same button, form and card take any brand: pick a theme above and watch every page change.
      </p>
    )
  if (page === 'components')
    return <p>The core components. Each is a native element with no behaviour library behind it: it works before any script runs.</p>
  if (page === 'overlays')
    return (
      <p>
        Dialogs, confirm dialogs and drawers are the browser’s own dialog element: the page behind is blocked, focus stays inside, and
        Escape closes them. Menus, popovers and tooltips open next to their button and load after the first paint.
      </p>
    )
  if (page === 'patterns')
    return (
      <p>
        Parts for content sites. A row scrolls sideways with its arrows at the top right, on every screen size. Share buttons are plain
        links. A poster shows initials until its picture arrives. An ad slot holds its height and shows one of your own products when no ad
        fills it.
      </p>
    )
  if (page === 'frame')
    return (
      <p>
        The same parts at two widths. On a phone the sections sit in a bottom tab bar, in reach of the thumb, and the rest is in a drawer
        behind the menu button. From 768 px the sections move into the header and the bar is gone. Nothing is in both places.
      </p>
    )
  if (page === 'themes')
    return <p>One set of components, five faces. Each column below carries its own theme; nothing else differs between them.</p>
  return <p>What every component reads. A theme sets the colours, one radius and the fonts; the scales are the same everywhere.</p>
}

function Content({ page }: { page: PageId }) {
  if (page === 'home') return <Home />
  if (page === 'components')
    return (
      <>
        <Buttons />
        <Badges />
        <Forms />
        <Alerts />
        <Cards />
        <EmptyState />
        <Words />
      </>
    )
  if (page === 'overlays')
    return (
      <section className="demo-section" aria-labelledby="open-one">
        <h2 id="open-one">Open one</h2>
        <OverlayButtons />
      </section>
    )
  if (page === 'patterns')
    return (
      <>
        <Rows />
        <SearchResults />
        <Sharing />
        <Posters />
        <Ads />
      </>
    )
  if (page === 'themes') return <Themes as="div" />
  return (
    <>
      <Tokens />
      <Report />
    </>
  )
}

function Home() {
  return (
    <>
      <section className="demo-section" aria-labelledby="install">
        <h2 id="install">Install</h2>
        <pre className="site-code">
          <code>bun add {SITE.packageName}@next</code>
        </pre>
        <pre className="site-code">
          <code>{`@import '${SITE.packageName}/tokens.css';
@import '${SITE.packageName}/tokens/themes/neutral.css';
@import '${SITE.packageName}/ui/core.css';`}</code>
        </pre>
      </section>
      <section className="demo-section" aria-labelledby="inside">
        <h2 id="inside">What is inside</h2>
        <div className="site-cards">
          {PAGES.filter((page) => page.id !== 'home').map((page) => (
            <Card key={page.id}>
              <CardHeader>
                <CardTitle>
                  <CardLink href={page.path}>{page.nav}</CardLink>
                </CardTitle>
                <CardDescription>{page.description}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>
      <Buttons />
    </>
  )
}
