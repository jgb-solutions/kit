import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { otherProducts, parseApps, parseCategoryNames, parseProductsFeed } from './feed'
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

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
const png = () => new Response(PNG, { headers: { 'content-type': 'image/png' } })
const one = { version: 1, products: [product('one')] }

/** Copies with this feed. `icon` answers for each icon. Every wait is over at once. */
async function copy(
  feed: unknown,
  icon: (url: string) => Response | Promise<Response> = () => svg(),
  options: Partial<CopyProductsOptions> = {},
) {
  let list: CopiedProducts | undefined
  const asked: string[] = []
  const fetch: Fetch = async (url) => {
    asked.push(url)
    return url.endsWith('/products.json') ? (feed instanceof Response ? feed.clone() : Response.json(feed)) : icon(url)
  }
  const files = (all: CopiedProducts) => {
    list = all
    return { [`${icons}/list.json`]: all }
  }
  const isNew = await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(copyProducts({ icons, files, fetch, ...options }), { startImmediately: true })
      while (fiber.pollUnsafe() === undefined) {
        yield* Effect.promise(() => Bun.sleep(2))
        yield* TestClock.adjust('1 minute')
      }
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )
  return { isNew, list, asked }
}
const read = (file: string) => Bun.file(`${icons}/${file}`).text()
const files = (list: CopiedProducts | undefined) => list?.products.map(({ iconFile }) => iconFile)

test('saves the list and its icons; an icon an app shares with its website is asked for once', async () => {
  const apps = [app('one', `${OURS}/one.svg`), app('two', `${OURS}/two-app.png`), app('three', null)]
  const products = [product('one'), product('two'), product('three'), product('app-two')]
  const { isNew, list, asked } = await copy({ version: 1, products, apps, categories }, (url) => (url.endsWith('.png') ? png() : svg()))
  expect(isNew).toBe(true)
  expect(files(list)).toEqual(['one.svg', 'two.svg', 'three.svg', 'app-two.svg'])
  expect(list?.apps.map(({ iconFile }) => iconFile)).toEqual(['one.svg', 'app.two.png', 'three.svg'])
  expect((await readdir(icons)).sort()).toEqual(['app-two.svg', 'app.two.png', 'list.json', 'one.svg', 'three.svg', 'two.svg'])
  expect(asked).toHaveLength(6)
  expect(warnings).toEqual([])
  // The copy reads like the feed
  const saved: unknown = JSON.parse(await read('list.json'))
  expect(parseProductsFeed(saved).map(({ id }) => id)).toEqual(['one', 'two', 'three', 'app-two'])
  expect(parseApps(saved)).toHaveLength(3)
  expect(parseCategoryNames(saved)).toEqual({ Tools: { fr: 'Outils' } })
  // Leaving itself out, an app keeps the icons
  expect(otherProducts(list?.products ?? [], 'one').map(({ iconFile }) => iconFile)).toEqual(['two.svg', 'three.svg', 'app-two.svg'])
})

const ODD_SVGS = [
  '<svg><SCRIPT>1</SCRIPT></svg>',
  '<svg><a href="javascript:1"/></svg>',
  '<svg><a href="java&#115;cript:1"/></svg>',
  '<!DOCTYPE svg [<!ENTITY a "b">]><svg/>',
  '<!DOCTYPE svg [<!ATTLIST svg onload CDATA "1">]><svg/>',
  '<?xml-stylesheet href="a.xsl"?><svg/>',
  '<x:svg xmlns:x="http://www.w3.org/2000/svg"/>',
  '<svg xmlns:x="http://www.w3.org/2000/svg"><x:script>1</x:script></svg>',
  '<svg xmlns:é="http://www.w3.org/2000/svg"><é:script>1</é:script></svg>',
  '<svg><set attributeName="onload" to="1"/></svg>',
  '<html><svg /></html>',
  'words <!-- <svg > -->',
]

test('keeps the icon from last time when the new one is no good, and gives none that never came', async () => {
  await Bun.write(`${icons}/one.svg`, 'saved')
  await Bun.write(`${icons}/empty.svg`, '')
  const feed = { version: 1, products: [product('one'), product('new'), product('empty')] }
  for (const bad of [
    () => new Response('gone', { status: 404 }),
    () => new Response(null, { status: 302, headers: { location: `${OURS}/other.svg` } }),
    () => svg(''),
    () => svg(`<svg/>${' '.repeat(200 * 1024)}`),
    () => svg('<html>'),
    () => svg('<svg/>', 'text/html'),
    () => svg('<svg/>', 'image/svg+xmlish'),
    () => svg('<svg><script>1</script></svg>'),
    () => svg('<svg onload="1"/>'),
    () => svg('<svg/onload=1>'),
    ...ODD_SVGS.map((text) => () => svg(text)),
    () => svg('<svg><foreignObject/></svg>'),
    () => Promise.reject(new TypeError('network down')),
    () => new Response(new ReadableStream({}), { headers: { 'content-type': 'image/svg+xml' } }),
  ]) {
    const { isNew, list } = await copy(feed, bad)
    expect(isNew).toBe(true)
    expect(files(list)).toEqual(['one.svg', null, null])
    expect(await read('one.svg')).toBe('saved')
    expect(warnings.splice(0)).toHaveLength(3)
  }
})

test('takes a plain picture, whatever stands before it', async () => {
  const start = '\ufeff<?xml version="1.0"?>\n<!-- made - by -- hand -->\n<!DOCTYPE svg PUBLIC "a" "b.dtd">\n'
  const good = `${start}<svg xmlns:x="a"><title>on = off</title><style>path{fill:red}</style></svg>`
  await copy(one, () => svg(good))
  expect(await read('one.svg')).toBe(good.slice(1)) // reading a file leaves the byte-order mark out
})

test('two builds at once leave whole files, and both say so', async () => {
  const runs = await Promise.all(Array.from({ length: 8 }, () => copy(one)))
  expect(runs.map(({ isNew }) => isNew)).toEqual(Array.from({ length: 8 }, () => true))
  expect((await readdir(icons)).sort()).toEqual(['list.json', 'one.svg'])
  expect(warnings).toEqual([])
})

test('an icon that is almost too large, and one that comes at the second try, are fine', async () => {
  await copy(one, () => svg(`<svg/>${' '.repeat(200 * 1024 - 6)}`))
  expect(await read('one.svg')).toHaveLength(200 * 1024)
  let tries = 0
  await copy(one, () => (++tries === 1 ? new Response('', { status: 503 }) : svg()))
  expect(await read('one.svg')).toBe('<svg/>')
  expect(warnings).toEqual([])
})

test('a new kind of icon that fails leaves the one of the other kind', async () => {
  await Bun.write(`${icons}/one.svg`, 'saved')
  const { list } = await copy({ version: 1, products: [product('one', `${OURS}/one.png`)] }, () => svg('no', 'image/png'))
  expect(files(list)).toEqual(['one.svg'])
})

test('takes icons from our own site only', async () => {
  const elsewhere = ['https://elsewhere.example.com/a.svg', 'https://jgb.solutions.example.com/a.svg', 'https://jgb.solutions/a.svg?x=.svg']
  const { list, asked } = await copy({ version: 1, products: [...elsewhere, null].map((icon, i) => product(`p${i}`, icon)) })
  expect(files(list)).toEqual([null, null, null, null])
  expect(asked).toHaveLength(1)
  expect(await readdir(icons)).toEqual(['list.json'])
})

test('writes nothing when the feed is refused, unreadable or empty', async () => {
  for (const feed of [new Response('no', { status: 404 }), new Response('<html>'), { version: 1, products: [] }]) {
    expect(await copy(feed)).toMatchObject({ isNew: false, list: undefined })
    expect(warnings.splice(0)).toEqual([expect.stringMatching(/^JGB products: kept the saved list \(products feed: /)])
  }
})

test('one file that cannot be written leaves the others from last time, and nothing half done', async () => {
  await Bun.write(`${icons}/a.json`, 'saved')
  await Bun.write(`${icons}/file`, '')
  const { isNew } = await copy(one, undefined, { files: () => ({ [`${icons}/a.json`]: 1, [`${icons}/file/b.json`]: 2 }) })
  expect(isNew).toBe(false)
  expect(await read('a.json')).toBe('saved')
  expect((await readdir(icons)).sort()).toEqual(['a.json', 'file', 'one.svg'])
  expect(warnings).toHaveLength(1)
})

test('whatever an app throws is a warning on one line, not a failed build', async () => {
  for (const error of [new Error('nothing to show\n::error::x\u001b[31m'), Object.create(null), undefined, 'text']) {
    const files = () => {
      throw error
    }
    expect((await copy(one, undefined, { files })).isNew).toBe(false)
    expect(warnings.splice(0)).toEqual([expect.stringMatching(/^JGB products: kept the saved list \([^\p{Cc}]*\)$/u)])
  }
  expect((await copy(one, undefined, { files: () => ({ [`${icons}/a.json`]: undefined }) })).isNew).toBe(false)
  expect((await copy(one, undefined, { files: () => ({}) })).isNew).toBe(false)
  expect((await copy(one, undefined, { icons: 'a\0b' })).isNew).toBe(false)
})

test('an app can change an icon; a change that fails, never ends or leaves nothing keeps the icon from last time', async () => {
  await copy(one, undefined, { icon: (bytes, file) => new TextEncoder().encode(`${file}:${bytes.length}`) })
  expect(await read('one.svg')).toBe('one.svg:6')
  const bad: NonNullable<CopyProductsOptions['icon']>[] = [
    () => Promise.reject(new Error('not a picture')),
    () => new Uint8Array(),
    () => new Promise(() => {}),
  ]
  for (const icon of bad) {
    const { list } = await copy(one, undefined, { icon })
    expect(files(list)).toEqual(['one.svg'])
    expect(await read('one.svg')).toBe('one.svg:6')
    expect(warnings.splice(0)).toEqual([expect.stringMatching(/^JGB products: one.svg not copied: /)])
  }
})

test('the names of categories: trimmed, short, in real languages, and none of them does harm', () => {
  const names = { fr: ' Jeux ', EN: 'no', x: 'no', es: 7, ht: '' }
  const odd: unknown = JSON.parse('{"categories":{"__proto__":{"names":{"fr":"P"}}}}')
  expect(parseCategoryNames({ categories: { Games: { id: 'games', icon: 'games.svg' } } })).toEqual({})
  const read = parseCategoryNames({ categories: { ' Games ': { names }, '': { names }, None: { names: {} }, Bad: 3 } })
  expect(read).toEqual({ Games: { fr: 'Jeux' } })
  expect(parseCategoryNames(odd).fr).toBeUndefined()
  expect(Object.getPrototypeOf(parseCategoryNames(odd))).toBe(Object.prototype)
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`c${i}`, { names: { fr: 'x'.repeat(50) } }]))
  expect(Object.keys(parseCategoryNames({ categories: many }))).toHaveLength(50)
  expect(parseCategoryNames({ categories: many }).c0?.fr).toHaveLength(40)
  expect(parseCategoryNames(null)).toEqual({})
})
