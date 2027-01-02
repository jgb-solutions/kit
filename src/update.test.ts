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

/** TanStack Start's answer when its build has no such function. */
const goneAnswer = (from?: string) =>
  Response.json(
    { error: { message: 'Server function info not found for 1f2e' } },
    { status: 500, headers: from ? { [VERSION_HEADER]: from } : {} },
  )
const goneError = new Error('Server function info not found for 1f2e')
/** The server's functions are gone; its version file says `latest`, or fails. */
function takeFunctions({ file = true, from }: { file?: boolean; from?: string } = {}) {
  spyOn(globalThis, 'fetch').mockImplementation((async (input: string) => {
    if (!input.startsWith('/version.json?')) return goneAnswer(from)
    return file ? Response.json({ version: latest }) : new Response('', { status: 404 })
  }) as unknown as typeof fetch)
}

test('a server function that is gone: the page loads in full at once, and its answer waits, a POST’s too', async () => {
  takeFunctions()
  const site = updates({ version: 'a' })
  expect(await settled(site.fetch('/_serverFn/1f2e', { method: 'POST' }))).toBe(false)
  expect(loads).toEqual(['reload'])
  expect(site.outdated(goneError)).toBe(true)
  expect(site.outdated(new Error('The title is too long'))).toBe(false)
})

test('a server function that is gone, for a page being opened: that page loads in full', async () => {
  const site = updates({ version: 'a' })
  latest = 'a'
  site.asked()
  site.opening('https://radio.test/one')
  await settled(Promise.resolve())
  latest = 'b'
  takeFunctions()
  void site.fetch('/_serverFn/1f2e')
  await settled(Promise.resolve())
  expect(loads).toEqual(['https://radio.test/one'])
})

// Without a version file that says so, too.
test.each([true, false])('gone while something plays: the note, and the next page after it loads in full (file: %p)', async (file) => {
  takeFunctions({ file })
  let playing = true
  const site = updates({ version: 'a', busy: () => playing })
  const answer = await site.fetch('/_serverFn/1f2e')
  expect(await answer.text()).toContain('not found')
  expect(site.state()).toEqual({ note: true, needed: null })
  expect(site.outdated(goneError)).toBe(true)
  expect(loads).toEqual([])
  playing = false
  site.asked()
  void site.opening('https://radio.test/two')
  expect(loads).toEqual(['https://radio.test/two'])
})

test.each([
  { name: 'a version file that names the new build', file: true },
  { name: 'no version file, and a header', file: false, from: 'b' },
  { name: 'neither', file: false },
])('still the old page after the full load: never a second one ($name)', async ({ file, from }) => {
  takeFunctions({ file, ...(from && { from }) })
  void updates({ version: 'a' }).fetch('/_serverFn/1f2e')
  await settled(Promise.resolve())
  expect(loads).toEqual(['reload'])

  // The tab after it, with the same code.
  const site = updates({ version: 'a' })
  for (const page of ['https://radio.test/', 'https://radio.test/one']) {
    site.asked()
    await site.opening(page)
    expect(await settled(site.fetch('/_serverFn/1f2e'))).toBe(true)
    expect(await site.broke(page)).toBe(false)
    site.opened()
  }
  expect(loads).toEqual(['reload'])
  // With nothing newer to be found, it is an error like any other.
  if (!file) expect(site.outdated(goneError)).toBe(false)
})

test.each([
  ['nothing', 'the file'],
  ['a header', 'nothing'],
  ['a header', 'the file'],
  ['the file', 'nothing'],
])('never a second load when the new version is named by %s, then by %s', async (...named) => {
  for (const by of named) {
    takeFunctions({ file: by === 'the file', ...(by === 'a header' && { from: 'c' }) })
    const site = updates({ version: 'a' })
    void site.fetch('/_serverFn/1f2e')
    await settled(Promise.resolve())
  }
  expect(loads).toEqual(['reload'])
})

test('another 500 is the site’s own error: no look, no load', async () => {
  const site = updates({ version: 'a' })
  const asked = spyOn(globalThis, 'fetch').mockImplementation((async () =>
    Response.json({ error: 'The database is away' }, { status: 500 })) as unknown as typeof fetch)
  expect(await (await site.fetch('/_serverFn/1f2e')).json()).toEqual({ error: 'The database is away' })
  expect(asked).toHaveBeenCalledTimes(1)
  expect(loads).toEqual([])
})

test('the fields’ selector holds no list in :not(), which Chrome 87 and older refuse', () => {
  const selectors: string[] = []
  const page = Object.assign(new EventTarget(), {
    hidden: false,
    querySelectorAll: (selector: string) => (selectors.push(selector), []),
  })
  give('document', page)
  give('window', new EventTarget())
  updates({ version: 'a' }).start()()
  expect(selectors).toHaveLength(1)
  expect(selectors[0]).toContain(':not([type=search])')
  expect(selectors[0]).not.toMatch(/:not\([^)]*,/)
})
