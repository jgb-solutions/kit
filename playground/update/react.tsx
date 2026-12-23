/**
 * A small site on TanStack Router, built twice (playground/update/page.ts): the second build's data answers have a
 * renamed field, which the first build's page breaks on. e2e/update.spec.ts plays them against each other.
 */
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Link, Outlet, RouterProvider } from '@tanstack/react-router'
import { createRoot } from 'react-dom/client'
import { useSyncExternalStore } from 'react'
import { UPDATE_TEXT, updates } from '../../src/update'
import type { SongData } from './song'
import { connectRouter, UpdateError, UpdateNote } from '../../src/update/react'

declare const BUILD: string

const asked = new URLSearchParams(location.search).get('lang')
const LANGUAGE = asked === 'fr' || asked === 'es' ? asked : 'en'
const WARNING = {
  en: 'Updating stops what’s playing.',
  fr: 'La mise à jour arrête la lecture.',
  es: 'Al actualizar se detiene la reproducción.',
}

const listeners = new Set<() => void>()
const player = new Audio('/silence.wav')
player.loop = true
for (const type of ['play', 'pause']) player.addEventListener(type, () => listeners.forEach((listener) => listener()))
const usePlaying = () =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
    () => !player.paused,
  )

const site = updates({ version: BUILD, busy: () => !player.paused })
Object.assign(window, { player, views: [] as string[] })

function Layout() {
  const playing = usePlaying()
  return (
    <>
      <header>
        <strong>Tidepool Radio, build {BUILD}</strong> <Link to="/">Home</Link>{' '}
        {['one', 'two', 'three'].map((id) => (
          <Link key={id} to="/song/$id" params={{ id }} style={{ marginInlineEnd: 8 }}>
            Song {id}
          </Link>
        ))}
        <button type="button" onClick={() => (playing ? player.pause() : void player.play())}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </header>
      <main>
        <Outlet />
      </main>
      <UpdateNote updates={site} text={UPDATE_TEXT[LANGUAGE]} warning={playing ? WARNING[LANGUAGE] : undefined} />
    </>
  )
}

const root = createRootRoute({ component: Layout })
const home = createRoute({
  getParentRoute: () => root,
  path: '/',
  component: () => (
    <>
      <h1>Home</h1>
      <label>
        Message <textarea />
      </label>
    </>
  ),
})
const song = createRoute({
  getParentRoute: () => root,
  path: '/song/$id',
  loader: async ({ params }) => {
    const answer = await site.fetch(`/api/song/${params.id}`)
    return (await answer.json()) as SongData
  },
  // A file of its own, as a site's pages are.
  component: lazyRouteComponent(() => import('./song'), 'Song'),
})

const router = createRouter({
  routeTree: root.addChildren([home, song]),
  defaultPreload: false,
  defaultErrorComponent: () => (
    <UpdateError updates={site}>
      <h1>Something went wrong</h1>
    </UpdateError>
  ),
})
connectRouter(router, site)
Object.assign(window, { router })
// What analytics and ads hang on.
router.subscribe('onResolved', ({ toLocation }) => (window as unknown as { views: string[] }).views.push(toLocation.pathname))

createRoot(document.getElementById('app')!).render(<RouterProvider router={router} />)
