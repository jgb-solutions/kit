import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test'
import { updates, VERSION_HEADER } from './update'

/** What a browser tab has, for the parts the browser tests can't reach: loads that never happen. */
let loads: string[] = []
let latest = 'b'
const had = new Map<string, PropertyDescriptor | undefined>()
function give(name: string, value: unknown) {
  had.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}

beforeEach(() => {
  jest.useFakeTimers()
  loads = []
  latest = 'b'
  const kept = new Map<string, string>()
  give('location', {
    href: 'https://radio.test/',
    origin: 'https://radio.test',
    assign: (href: string) => void loads.push(href),
    reload: () => void loads.push('reload'),
  })
  give('navigator', { onLine: true })
  give('sessionStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  })
  spyOn(globalThis, 'fetch').mockImplementation((async (input: string) =>
    input === '/version.json'
      ? Response.json({ version: latest })
      : new Response('data', { headers: { [VERSION_HEADER]: latest } })) as unknown as typeof fetch)
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  for (const [name, descriptor] of had) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
  had.clear()
})

const settled = async (promise: Promise<unknown>) => {
  let done = false
  void promise.then(() => (done = true))
  for (let i = 0; i < 20; i++) await Promise.resolve()
  return done
}

test('a full load that was cancelled holds nothing back for good', async () => {
  const site = updates({ version: 'a' })
  site.opening('https://radio.test/one')
  const data = site.fetch('/api/one')
  expect(await settled(data)).toBe(false)
  expect(loads).toEqual(['https://radio.test/one'])
  jest.advanceTimersByTime(20_000)
  expect(await settled(data)).toBe(true)
})

test('the answer to a POST is never held back', async () => {
  const site = updates({ version: 'a' })
  site.opening('https://radio.test/one')
  expect(await settled(site.fetch('/api/save', { method: 'POST' }))).toBe(true)
  expect(loads).toEqual([])
})

test('a page that broke is nobody’s concern once another is being opened', async () => {
  const site = updates({ version: 'a', busy: () => true })
  let back = 0
  site.asked()
  site.opening('https://radio.test/one')
  const answer = site.broke('https://radio.test/one', () => void back++)
  site.asked()
  expect(await answer).toBe(false)
  expect(back).toBe(0)
})

test('an address on another site is never opened', () => {
  const site = updates({ version: 'a' })
  site.opening('https://elsewhere.test/one')
  expect(site.answered('b')).toBeNull()
  expect(loads).toEqual([])
})
