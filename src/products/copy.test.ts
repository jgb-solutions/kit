import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { type CopiedProducts, copyProducts, type CopyProductsOptions, type Fetch } from './effect'

const root = await mkdtemp(`${tmpdir()}/kit-products-`)
afterAll(() => rm(root, { recursive: true }))
let icons = ''
let warnings: string[] = []
const spies = [
  spyOn(console, 'warn').mockImplementation((text: string) => void warnings.push(text)),
  spyOn(console, 'log').mockImplementation(() => {}),
]
afterAll(() => {
  for (const spy of spies) spy.mockRestore()
})
beforeEach(async () => {
  icons = await mkdtemp(`${root}/icons-`)
})
afterEach(() => {
  warnings = []
})

const OURS = 'https://jgb.solutions/assets'
const product = (id: string, icon: string | null = `${OURS}/${id}.svg`) => {
  return { id, name: id, tagline: 'Words', url: `https://${id}.example.com/`, kind: 'web-app', category: 'Tools', icon }
}
const app = (id: string, icon: string | null) => {
  const stores = [{ store: 'googlePlay', url: 'https://play.google.com/store/apps/details?id=com.example.one' }]
  return { id, product: id, name: id, tagline: 'An app', icon, stores }
}
const categories = { Tools: { names: { fr: 'Outils' } } }
const svg = (body = '<svg/>', type = 'image/svg+xml') => new Response(body, { headers: { 'content-type': type } })

/** Copies with this feed. `icon` answers for each icon. A minute goes by at once, so every wait is over. */
async function copy(
  feed: unknown,
  icon: (url: string) => Response | Promise<Response> = () => svg(),
  options: Partial<CopyProductsOptions> = {},
) {
  const lists: CopiedProducts[] = []
  const asked: string[] = []
  const fetch: Fetch = async (url) => {
    asked.push(url)
    return url.endsWith('/products.json') ? (feed instanceof Response ? feed.clone() : Response.json(feed)) : icon(url)
  }
  const saved = await Effect.runPromise(
    Effect.gen(function* () {
      const work = copyProducts({ icons, save: (list) => void lists.push(list), fetch, ...options })
      const fiber = yield* Effect.forkChild(work, { startImmediately: true })
      while (fiber.pollUnsafe() === undefined) {
        yield* Effect.promise(() => Bun.sleep(2))
        yield* TestClock.adjust('1 minute')
      }
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )
  return { saved, list: lists[0], asked }
}
const files = (list: CopiedProducts | undefined) => list?.products.map(({ iconFile }) => iconFile)

test('saves the list with its icons; an icon an app shares with its website is asked for once', async () => {
  const apps = [app('one', `${OURS}/one.svg`), app('two', `${OURS}/two-app.png`)]
  const feed = { version: 1, products: [product('one'), product('two')], apps, categories }
  const { saved, list, asked } = await copy(feed, (url) => (url.endsWith('.png') ? svg('png', 'image/png') : svg()))
  expect(saved).toBe(true)
  expect(files(list)).toEqual(['one.svg', 'two.svg'])
  expect(list?.apps.map(({ iconFile }) => iconFile)).toEqual(['one.svg', 'app-two.png'])
  expect(list?.categories).toEqual({ Tools: { fr: 'Outils' } })
  expect((await readdir(icons)).sort()).toEqual(['app-two.png', 'one.svg', 'two.svg'])
  expect(asked).toHaveLength(4)
  expect(warnings).toEqual([])
})

test('keeps the icon from last time when the new one is no good, and gives none that never came', async () => {
  await Bun.write(`${icons}/one.svg`, 'saved')
  const feed = { version: 1, products: [product('one'), product('new')] }
  for (const bad of [
    () => new Response('gone', { status: 404 }),
    () => new Response(null, { status: 302, headers: { location: `${OURS}/other.svg` } }),
    () => svg(''),
    () => svg('x'.repeat(200 * 1024 + 1)),
    () => svg('<html>', 'text/html'),
    () => svg('png', 'image/png'),
    () => Promise.reject(new TypeError('network down')),
    () => new Response(new ReadableStream({}), { headers: { 'content-type': 'image/svg+xml' } }),
  ]) {
    const { saved, list } = await copy(feed, bad)
    expect(saved).toBe(true)
    expect(files(list)).toEqual(['one.svg', null])
    expect(await Bun.file(`${icons}/one.svg`).text()).toBe('saved')
    expect(warnings.splice(0)).toHaveLength(2)
  }
})

test('takes icons from our own site only', async () => {
  const elsewhere = ['https://elsewhere.example.com/a.svg', 'https://jgb.solutions.example.com/a.svg', 'https://jgb.solutions/a.svg?x=.svg']
  const { list, asked } = await copy({ version: 1, products: [...elsewhere, null].map((icon, i) => product(`p${i}`, icon)) })
  expect(files(list)).toEqual([null, null, null, null])
  expect(asked).toHaveLength(1)
  expect(await readdir(icons)).toEqual([])
})

test('saves nothing when the feed is refused, unreadable or empty', async () => {
  for (const feed of [new Response('no', { status: 404 }), new Response('<html>'), { version: 1, products: [] }]) {
    expect(await copy(feed)).toMatchObject({ saved: false, list: undefined })
    expect(warnings.splice(0)).toEqual([expect.stringMatching(/^JGB products: kept the saved list \(products feed: /)])
  }
})

test('a list that cannot be saved is a warning, not a failed build', async () => {
  const save = () => Promise.reject(new Error('disk full'))
  expect((await copy({ version: 1, products: [product('one')] }, undefined, { save })).saved).toBe(false)
  expect(warnings).toEqual(['JGB products: kept the saved list (disk full)'])
})

test('an app can change an icon, and a change that fails keeps the icon from last time', async () => {
  const feed = { version: 1, products: [product('one')] }
  await copy(feed, undefined, { icon: (bytes, file) => new TextEncoder().encode(`${file}:${bytes.length}`) })
  expect(await Bun.file(`${icons}/one.svg`).text()).toBe('one.svg:6')
  const { list } = await copy(feed, undefined, { icon: () => Promise.reject(new Error('not a picture')) })
  expect(files(list)).toEqual(['one.svg'])
  expect(warnings).toEqual(['JGB products: one.svg not copied: not a picture'])
})
