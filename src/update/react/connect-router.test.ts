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
  const history = { location: { href: '/' }, replace: () => {} }
  const router = { history, load: async () => void calls.push('load') }
  connectRouter(router, updates)
  calls.length = 0
  return { calls, router, history }
}

test('a page the server drew: the router never loads it, and the first page change still counts', async () => {
  const { calls, router, history } = site()
  history.location = { href: '/songs' }
  await router.load()
  expect(calls).toEqual(['asked', 'opening /songs', 'load', 'opened'])
})

test('a page the browser draws: its first load is no page change, nor is a move inside it', async () => {
  const { calls, router, history } = site()
  await router.load()
  history.location = { href: '/#part' }
  await router.load()
  expect(calls).toEqual(['load', 'opened', 'load', 'opened'])
})
