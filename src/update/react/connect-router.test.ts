import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { Updates } from '../../update'
import { connectRouter } from './UpdateNote'

const before = Object.getOwnPropertyDescriptor(globalThis, 'window')
beforeEach(() => Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true }))
afterEach(() => {
  if (before) Object.defineProperty(globalThis, 'window', before)
  else Reflect.deleteProperty(globalThis, 'window')
})

function site() {
  const calls: string[] = []
  const updates = {
    asked: () => void calls.push('asked'),
    opening: (href: string) => (calls.push(`opening ${href}`), null),
    opened: () => void calls.push('opened'),
    busy: () => false,
  } as unknown as Updates
  const history = { location: { href: '/' }, replace: () => {}, flush: () => void calls.push('flush') }
  const router = { history, load: async () => void calls.push('load') }
  connectRouter(router, updates)
  calls.length = 0
  return { calls, router, history, updates }
}

test('a page the server drew: the router never loads it, and the first page change still counts', async () => {
  const { calls, router, history } = site()
  history.location = { href: '/songs' }
  await router.load()
  expect(calls).toEqual(['asked', 'flush', 'opening /songs', 'load', 'opened'])
})

test('a page the browser draws: its first load is no page change, nor is a move inside it', async () => {
  const { calls, router, history } = site()
  await router.load()
  history.location = { href: '/#part' }
  await router.load()
  expect(calls).toEqual(['load', 'opened', 'load', 'opened'])
})

test('a page that changes its own state as it opens: one page change, and the router starts at once', async () => {
  const { calls, router, history } = site()
  history.location = { href: '/practice' }
  const first = router.load()
  const second = router.load()
  history.location = { href: '/practice?text=3' }
  const third = router.load()
  const again = ['flush', 'opening /practice', 'load']
  expect(calls).toEqual(['asked', ...again, ...again, 'flush', 'opening /practice?text=3', 'load'])
  await Promise.all([first, second, third])
  expect(calls.slice(10)).toEqual(['opened'])
})

test('both calls for a page wait for its full load', async () => {
  const { calls, router, history, updates } = site()
  let cancelled = () => {}
  const load = new Promise<void>((resolve) => (cancelled = resolve))
  updates.opening = () => load
  history.location = { href: '/practice' }
  const both = Promise.all([router.load(), router.load()])
  await Promise.resolve()
  expect(calls).toEqual(['asked', 'flush', 'flush'])
  cancelled()
  await both
  expect(calls).toEqual(['asked', 'flush', 'flush', 'load', 'opened'])
})

test('back to the page on screen before the other one opened: that one is no longer asked for', async () => {
  const { calls, router, history } = site()
  history.location = { href: '/songs' }
  const songs = router.load()
  history.location = { href: '/' }
  await Promise.all([songs, router.load()])
  expect(calls).toEqual(['asked', 'flush', 'opening /songs', 'load', 'asked', 'load', 'opened'])
})
