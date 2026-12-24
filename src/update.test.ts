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
    input.startsWith('/version.json?')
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

test('a browser without AbortSignal.timeout changes pages and still looks for a new version', async () => {
  const has = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')
  if (!has) throw new Error('nothing to take away')
  Reflect.deleteProperty(AbortSignal, 'timeout')
  try {
    const site = updates({ version: 'a' })
    expect(site.opening('https://radio.test/one')).toBeNull()
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(site.state().note || site.opening('https://radio.test/two') !== null).toBe(true)
  } finally {
    Object.defineProperty(AbortSignal, 'timeout', has)
  }
})

test('a version file that never answers is given up on after 10 seconds', async () => {
  let given: AbortSignal | null | undefined
  spyOn(globalThis, 'fetch').mockImplementation(((_: string, init?: RequestInit) => {
    given = init?.signal
    return new Promise((_answer, refuse) => given?.addEventListener('abort', () => refuse(new Error('stopped'))))
  }) as unknown as typeof fetch)
  const site = updates({ version: 'a' })
  site.opening('https://radio.test/one')
  jest.advanceTimersByTime(9999)
  expect(given?.aborted).toBe(false)
  jest.advanceTimersByTime(1)
  expect(given?.aborted).toBe(true)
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

test('an address on another site is never opened', async () => {
  const site = updates({ version: 'a' })
  site.opening('https://elsewhere.test/one')
  await site.answered('b')
  expect(loads).toEqual([])
})

test('data an edge kept from an older build loads nothing in full, and is asked about once', async () => {
  const site = updates({ version: 'b' })
  let looks = 0
  spyOn(globalThis, 'fetch').mockImplementation((async (input: string) => {
    if (input.startsWith('/version.json?')) looks++
    return input.startsWith('/version.json?')
      ? Response.json({ version: 'b' })
      : new Response('data', { headers: { [VERSION_HEADER]: 'a' } })
  }) as unknown as typeof fetch)
  for (const page of ['one', 'two', 'three']) {
    site.asked()
    await site.opening(`https://radio.test/${page}`)
    await site.fetch(`/api/${page}`)
    site.opened()
  }
  expect(loads).toEqual([])
  expect(looks).toBe(1)
})

test('data fetched ahead from a newer build: the next page loads in full', async () => {
  const site = updates({ version: 'a' })
  await site.fetch('/api/one')
  site.asked()
  void site.opening('https://radio.test/one')
  await settled(Promise.resolve())
  expect(loads).toEqual(['https://radio.test/one'])
})
