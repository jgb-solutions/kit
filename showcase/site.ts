import { LOOK_NAMES, LOOKS, type LookName } from '../playground/ui-themes'

/**
 * What the public showcase is and what it holds: one place, read by the pages, the build
 * (scripts/build-showcase.ts) and the tests. Only invented theme names appear here: this site names
 * no app.
 */
export const SITE = {
  name: 'JGB Solutions UI',
  /** Overridden by SHOWCASE_ORIGIN at build time (a preview build has its own address). */
  origin: 'https://ui.jgb.solutions',
  repository: 'https://github.com/jgb-solutions/kit',
  npm: 'https://www.npmjs.com/package/@jgb-solutions/kit',
  packageName: '@jgb-solutions/kit',
} as const

export type PageId = 'home' | 'components' | 'overlays' | 'patterns' | 'frame' | 'themes' | 'tokens'
export type PageInfo = {
  id: PageId
  /** Always with a trailing slash: it is a folder with an index.html. */
  path: string
  nav: string
  /** The page's one h1. */
  heading: string
  /** The browser tab and search result title. */
  title: string
  description: string
}

export const PAGES: readonly PageInfo[] = [
  {
    id: 'home',
    path: '/',
    nav: 'Overview',
    heading: 'One set of components, many faces',
    title: 'JGB Solutions UI: one set of components, many faces',
    description:
      'An open-source React design system: plain HTML components styled by design tokens, five themes in light and dark, and dialogs on the browser’s own element. See every piece live.',
  },
  {
    id: 'components',
    path: '/components/',
    nav: 'Components',
    heading: 'Components',
    title: 'Components: buttons, forms, cards and more | JGB Solutions UI',
    description:
      'Every core component live: buttons, badges, chips, form fields, alerts, cards, avatars and empty states. Plain HTML, no behaviour library, in five themes, light and dark.',
  },
  {
    id: 'overlays',
    path: '/overlays/',
    nav: 'Dialogs and menus',
    heading: 'Dialogs and menus',
    title: 'Dialogs, drawers, menus and popovers | JGB Solutions UI',
    description:
      'Open each one: dialogs, confirm dialogs and drawers on the browser’s own dialog element, and menus, popovers and tooltips that load after the first paint.',
  },
  {
    id: 'patterns',
    path: '/patterns/',
    nav: 'Patterns',
    heading: 'Rows, sharing and ad slots',
    title: 'Patterns: rows, share buttons, posters and ad slots | JGB Solutions UI',
    description:
      'Parts for content sites: rows that scroll sideways with arrows at the top right, share buttons as plain links, posters with a fallback, and ad slots that never show a blank box.',
  },
  {
    id: 'frame',
    path: '/frame/',
    nav: 'App frame',
    heading: 'Header, tab bar and menu',
    title: 'App frame: header, bottom tab bar and menu drawer | JGB Solutions UI',
    description:
      'The frame of a content site: a sticky header, a bottom tab bar for phones with the sections people use every day, and a side drawer for the rest. One set of parts, two layouts.',
  },
  {
    id: 'themes',
    path: '/themes/',
    nav: 'Themes',
    heading: 'Themes',
    title: 'Five themes, one set of components | JGB Solutions UI',
    description:
      'The same components in five themes side by side. A theme is one typed object: colours, one radius and fonts, checked for contrast before it ships.',
  },
  {
    id: 'tokens',
    path: '/tokens/',
    nav: 'Tokens',
    heading: 'Design tokens',
    title: 'Design tokens: colour, type, space and motion | JGB Solutions UI',
    description:
      'The tokens every component reads: colours with shadcn’s names, a type scale, spacing, radii, elevation and motion, plus the contrast report of the theme you picked.',
  },
]

export const pageOf = (id: PageId): PageInfo => PAGES.find((page) => page.id === id)!

/** A theme's schemes: some themes are light only or dark only. */
export const schemesOf = (look: LookName) => ({ light: Boolean(LOOKS[look].theme.light), dark: Boolean(LOOKS[look].theme.dark) })

export type Prefs = { look: LookName; scheme: 'light' | 'dark' | null; phone: boolean; frame: boolean }
export const DEFAULT_PREFS: Prefs = { look: 'neutral', scheme: null, phone: false, frame: false }

/**
 * Runs in the page's <head>, before the first paint: the theme and scheme from the address
 * (`?theme=`, `?scheme=`) or from the last visit, as attributes on <html>. The stylesheet does the
 * rest, so there is no flash of another theme. Kept tiny and dependency-free: the build inlines it and
 * puts its hash in the Content-Security-Policy.
 */
export const HEAD_SCRIPT = `(function(){try{var d=document.documentElement,p=new URLSearchParams(location.search),s=localStorage,t=p.get('theme')||s.getItem('kit-look'),c=p.get('scheme')||s.getItem('kit-scheme');if(/^(${LOOK_NAMES.join('|')})$/.test(t)){d.setAttribute('data-kit-theme',t);if(t==='admin')d.setAttribute('data-density','compact')}if(c==='light'||c==='dark')d.setAttribute('data-theme',c);if(p.get('frame')==='1')d.setAttribute('data-frame','')}catch(e){}})()`
