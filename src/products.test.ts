import { describe, expect, test } from 'bun:test'
import { LOCALES } from './i18n'
import {
  byCategory,
  fetchProducts,
  fetchProductsFeed,
  type JgbAppStoreLink,
  jgbLogoSvg,
  otherApps,
  otherProducts,
  parseApps,
  parseProductsFeed,
  PRODUCTS_FEED_URL,
  PRODUCTS_TEXT,
  productsText,
  productTagline,
  safeHttpsUrl,
} from './products'

const product = (overrides: Record<string, unknown> = {}) => ({
  id: 'musivo',
  name: 'Musivo',
  tagline: 'Find any song',
  url: 'https://musivo.app/',
  kind: 'web-app',
  category: 'Entertainment',
  icon: 'https://jgb.solutions/assets/images/products/musivo.svg',
  app: { scheme: 'musivo', ios: 'solutions.jgb.musivo', android: 'solutions.jgb.musivo', appStore: null, googlePlay: null },
  ...overrides,
})
const feed = (...products: unknown[]) => ({ version: 1, products })

describe('parseProductsFeed', () => {
  test('reads a good feed', () => {
    const [musivo] = parseProductsFeed(feed(product()))
    expect(musivo).toEqual({
      id: 'musivo',
      name: 'Musivo',
      tagline: 'Find any song',
      taglines: {},
      url: 'https://musivo.app/',
      kind: 'web-app',
      category: 'Entertainment',
      icon: 'https://jgb.solutions/assets/images/products/musivo.svg',
      app: { scheme: 'musivo', ios: 'solutions.jgb.musivo', android: 'solutions.jgb.musivo', appStore: null, googlePlay: null },
    })
  })
  test('refuses a wrong envelope, a bad product, a duplicate or a non-https site', () => {
    expect(() => parseProductsFeed(null)).toThrow()
    expect(() => parseProductsFeed({ version: 2, products: [] })).toThrow()
    expect(() => parseProductsFeed(feed('x'))).toThrow()
    expect(() => parseProductsFeed(feed(product({ name: '  ' })))).toThrow()
    expect(() => parseProductsFeed(feed(product({ kind: 'toy' })))).toThrow()
    expect(() => parseProductsFeed(feed(product(), product()))).toThrow(/twice/)
    expect(() => parseProductsFeed(feed(product({ id: '../x' })))).toThrow(/bad id/)
    for (const url of ['http://musivo.app/', 'javascript:alert(1)', 'https://user:pw@musivo.app/', 'musivo.app'])
      expect(() => parseProductsFeed(feed(product({ url })))).toThrow(/https/)
  })
  test('an older feed without categories gets one from its kind', () => {
    expect(parseProductsFeed(feed(product({ category: undefined, kind: 'game' })))[0]!.category).toBe('Games')
  })
  test('icons: https SVG or PNG only', () => {
    expect(parseProductsFeed(feed(product({ icon: 'https://x.com/a.png' })))[0]!.icon).toBe('https://x.com/a.png')
    expect(parseProductsFeed(feed(product({ icon: 'http://x.com/a.png' })))[0]!.icon).toBeNull()
    expect(parseProductsFeed(feed(product({ icon: 'https://x.com/a.gif' })))[0]!.icon).toBeNull()
    expect(parseProductsFeed(feed(product({ icon: 'https://x.com/a.php?f=.png' })))[0]!.icon).toBeNull()
  })
  test('a bad app block counts as no app, never a system scheme', () => {
    const app = product().app
    for (const scheme of ['tel', 'sms', 'https', 'intent', 'file', 'itms-apps', 'Musivo', 'x', 'a b'])
      expect(parseProductsFeed(feed(product({ app: { ...app, scheme } })))[0]!.app).toBeNull()
    expect(parseProductsFeed(feed(product({ app: 'musivo' })))[0]!.app).toBeNull()
  })
  test('store pages must be the real stores', () => {
    const app = {
      ...product().app,
      appStore: 'https://evil.example/apps.apple.com/',
      googlePlay: 'https://play.google.com/store/apps/details?id=solutions.jgb.musivo',
    }
    const parsed = parseProductsFeed(feed(product({ app })))[0]!.app!
    expect(parsed.appStore).toBeNull()
    expect(parsed.googlePlay).toBe('https://play.google.com/store/apps/details?id=solutions.jgb.musivo')
  })
})

describe('taglines in other languages', () => {
  const taglines = { fr: 'Trouvez une chanson', es: 'Encuentra una canción' }
  const parse = (value: unknown) => parseProductsFeed(feed(product({ taglines: value })))[0]!

  test('a feed without the map shows the English tagline everywhere', () => {
    const musivo = parse(undefined)
    expect(musivo.taglines).toEqual({})
    for (const locale of [...LOCALES, undefined]) expect(productTagline(musivo, locale)).toBe('Find any song')
  })
  test('a full map: each language gets its own, and English stays English', () => {
    const musivo = parse(taglines)
    expect(productTagline(musivo, 'fr')).toBe('Trouvez une chanson')
    expect(productTagline(musivo, 'es')).toBe('Encuentra una canción')
    expect(productTagline(musivo, 'en')).toBe('Find any song')
  })
  test('a partial map falls back to English for the missing language', () => {
    const musivo = parse({ fr: 'Trouvez une chanson' })
    expect(productTagline(musivo, 'fr')).toBe('Trouvez une chanson')
    expect(productTagline(musivo, 'es')).toBe('Find any song')
  })
  test('a regional or unknown locale: its main language, else English', () => {
    const musivo = parse(taglines)
    expect(productTagline(musivo, 'es-MX')).toBe('Encuentra una canción')
    expect(productTagline(musivo, 'fr_CA')).toBe('Trouvez une chanson')
    expect(productTagline(musivo, 'de')).toBe('Find any song')
    expect(productTagline(musivo, '')).toBe('Find any song')
    // Never a property of Object.prototype.
    for (const locale of ['constructor', 'toString', '__proto__', 'hasOwnProperty'])
      expect(productTagline(musivo, locale)).toBe('Find any song')
    expect(productTagline({ tagline: 'Find any song' }, 'fr')).toBe('Find any song')
  })
  test('oversize text is cut to 160 characters, like the English tagline', () => {
    expect(parse({ fr: `  ${'é'.repeat(400)}  ` }).taglines!.fr).toBe('é'.repeat(160))
  })
  test('a malformed map or entry is left out, never breaking the list', () => {
    for (const value of ['Trouvez', 42, null, ['fr', 'x']]) expect(parse(value).taglines).toEqual({})
    const musivo = parse({ fr: '  ', es: 42, FR: 'x', 'fr-CA': 'x', '../x': 'x', __proto__: 'x', ht: ' Jwenn nenpòt chante ' })
    expect(musivo.taglines).toEqual({ ht: 'Jwenn nenpòt chante' })
    expect(
      Object.keys(
        parse(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`l${String.fromCharCode(97 + (i % 26))}${i < 26 ? '' : 'z'}`, 'x'])))
          .taglines!,
      ),
    ).toHaveLength(16)
  })
  test('productsText carries its language, so the screen picks the tagline', () => {
    expect(productsText('fr', 'Musivo').locale).toBe('fr')
    expect(productsText('de', 'Musivo').locale).toBe('en')
    expect(productTagline(parse(taglines), productsText('es', 'Musivo').locale)).toBe('Encuentra una canción')
  })
})

test('safeHttpsUrl', () => {
  expect(safeHttpsUrl('https://jgb.solutions/')).toBe('https://jgb.solutions/')
  expect(safeHttpsUrl('https://localhost/')).toBeNull()
  expect(safeHttpsUrl(42)).toBeNull()
})

test('byCategory keeps the feed order; otherProducts hides the app itself', () => {
  const list = parseProductsFeed(
    feed(product(), product({ id: 'street-brawl', category: 'Games' }), product({ id: 'cinetta' }), product({ id: 'top-facts' })),
  )
  expect(byCategory(list).map((group) => [group.category, group.products.map((p) => p.id)])).toEqual([
    ['Entertainment', ['musivo', 'cinetta', 'top-facts']],
    ['Games', ['street-brawl']],
  ])
  expect(otherProducts(list, 'top-facts').map((p) => p.id)).toEqual(['musivo', 'street-brawl', 'cinetta'])
})

describe('fetchProducts', () => {
  const respond = (body: string, init: ResponseInit = {}) => (async () => new Response(body, init)) as unknown as typeof fetch
  test('reads the feed with no redirects', async () => {
    let seen: RequestInit | undefined
    const fetchImpl = (async (url: string, init: RequestInit) => {
      expect(url).toBe(PRODUCTS_FEED_URL)
      seen = init
      return new Response(JSON.stringify(feed(product())))
    }) as unknown as typeof fetch
    expect((await fetchProducts({ fetch: fetchImpl })).map((p) => p.id)).toEqual(['musivo'])
    // 'manual', not 'error': products.workerd.test.ts shows why.
    expect(seen?.redirect).toBe('manual')
  })
  test('refuses a redirect, as a server or a browser gives it back', async () => {
    const moved = respond('', { status: 302, headers: { location: 'https://elsewhere.example.com/' } })
    expect(fetchProducts({ fetch: moved })).rejects.toThrow(/302/)
    const opaque = (async () => Response.error()) as unknown as typeof fetch
    expect(fetchProducts({ fetch: opaque })).rejects.toThrow(/HTTP 0/)
  })
  test('fails on a bad status, a huge body, bad JSON or an http feed', async () => {
    expect(fetchProducts({ fetch: respond('{}', { status: 500 }) })).rejects.toThrow(/500/)
    expect(fetchProducts({ fetch: respond('x'.repeat(300 * 1024)) })).rejects.toThrow(/too large/)
    expect(fetchProducts({ fetch: respond('not json') })).rejects.toThrow()
    expect(fetchProducts({ url: 'http://jgb.solutions/products.json', fetch: respond('{}') })).rejects.toThrow(/https/)
  })
  test('gives up after the timeout', async () => {
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch
    expect(fetchProducts({ fetch: hang, timeoutMs: 10 })).rejects.toThrow(/aborted/)
  })
})

test('words in every kit language, naming the app', () => {
  for (const locale of LOCALES) {
    const text = PRODUCTS_TEXT[locale]('Musivo')
    expect(text.intro).toContain('Musivo')
    expect(text.productLabel('A', 'B')).toContain('B')
    expect(Object.keys(text.categories).sort()).toEqual(Object.keys(productsText('en', 'x').categories).sort())
  }
  expect(productsText('xx', 'Musivo').moreFrom).toBe('More from JGB Solutions')
})

test('the logo takes only hex colours', () => {
  expect(jgbLogoSvg({ mark: '#111111' })).toContain('fill="#111111"')
  expect(jgbLogoSvg({ mark: '"/><script>' })).toContain('fill="#ffffff"')
})

const PLAY = 'https://play.google.com/store/apps/details?id=solutions.jgb.onair'
const storeApp = (overrides: Record<string, unknown> = {}) => ({
  id: 'on-air',
  product: 'on-air',
  name: 'OnAir',
  tagline: 'Live TV, radio and podcasts',
  taglines: { fr: 'TV, radio, podcasts en direct' },
  icon: 'https://jgb.solutions/assets/images/products/on-air.svg',
  stores: [{ store: 'googlePlay', url: PLAY }],
  ...overrides,
})
const withApps = (...apps: unknown[]) => ({ ...feed(product()), apps })
const storesOf = (stores: unknown[]) => parseApps(withApps(storeApp({ stores })))[0]?.stores ?? []

describe('parseApps', () => {
  test('reads the Apps section', () => {
    expect(parseApps(withApps(storeApp()))).toEqual([
      {
        id: 'on-air',
        product: 'on-air',
        name: 'OnAir',
        tagline: 'Live TV, radio and podcasts',
        taglines: { fr: 'TV, radio, podcasts en direct' },
        icon: 'https://jgb.solutions/assets/images/products/on-air.svg',
        stores: [{ store: 'googlePlay', url: PLAY }],
      },
    ])
  })

  test('is optional: an older feed, or a malformed list, gives no apps and never throws', () => {
    expect(parseApps(feed(product()))).toEqual([])
    expect(parseApps({ ...feed(product()), apps: 'nope' })).toEqual([])
    expect(parseApps(null)).toEqual([])
    expect(parseApps(withApps(null, 42, 'x'))).toEqual([])
    // The websites still parse next to a broken Apps list
    expect(parseProductsFeed({ ...feed(product()), apps: { broken: true } })).toHaveLength(1)
  })

  test('keeps every known store, in feed order', () => {
    const stores: JgbAppStoreLink[] = [
      { store: 'appStore', url: 'https://apps.apple.com/app/id123' },
      { store: 'googlePlay', url: PLAY },
      { store: 'galaxyStore', url: 'https://galaxystore.samsung.com/detail/solutions.jgb.onair' },
      { store: 'amazonAppstore', url: 'https://www.amazon.com/dp/B0ABCDEFGH' },
    ]
    expect(storesOf(stores)).toEqual(stores)
    expect(storesOf([{ store: 'amazonAppstore', url: 'https://www.amazon.com/gp/mas/dl/android?p=solutions.jgb.onair' }])).toHaveLength(1)
  })

  test("keeps only each store's own app pages", () => {
    const bad = [
      { store: 'googlePlay', url: 'http://play.google.com/store/apps/details?id=x' },
      { store: 'googlePlay', url: 'https://play.google.com.evil.example/store/apps/details?id=x' },
      { store: 'googlePlay', url: 'https://evil.example/?https://play.google.com/store/apps/details?id=x' },
      { store: 'googlePlay', url: 'https://user:pw@play.google.com/store/apps/details?id=x' },
      { store: 'googlePlay', url: 'javascript:alert(1)' },
      // A real store page under the wrong store
      { store: 'appStore', url: PLAY },
      { store: 'galaxyStore', url: 'https://apps.apple.com/app/id1' },
      { store: 'amazonAppstore', url: 'https://www.amazon.com/s?k=onair' },
    ]
    for (const entry of bad) expect(storesOf([entry]), entry.url).toEqual([])
  })

  test('drops unknown stores and a repeated store', () => {
    expect(
      storesOf([
        { store: 'fdroid', url: 'https://f-droid.org/packages/x' },
        { store: 'toString', url: PLAY },
      ]),
    ).toEqual([])
    expect(
      storesOf([
        { store: 'googlePlay', url: PLAY },
        { store: 'googlePlay', url: 'https://play.google.com/store/apps/details?id=other' },
      ]),
    ).toEqual([{ store: 'googlePlay', url: PLAY }])
  })

  test('drops apps without a store link, with bad fields or a repeated id', () => {
    expect(parseApps(withApps(storeApp({ stores: [] })))).toEqual([])
    expect(parseApps(withApps(storeApp({ stores: undefined })))).toEqual([])
    expect(parseApps(withApps(storeApp({ stores: [{ store: 'googlePlay', url: 'https://evil.example/app' }] })))).toEqual([])
    expect(parseApps(withApps(storeApp({ name: '' })))).toEqual([])
    expect(parseApps(withApps(storeApp({ id: 'Bad Id' })))).toEqual([])
    expect(parseApps(withApps(storeApp({ product: 42 })))).toEqual([])
    expect(parseApps(withApps(storeApp(), storeApp({ name: 'Copy' }))).map((a) => a.name)).toEqual(['OnAir'])
  })

  test('drops a bad icon but keeps the app', () => {
    expect(parseApps(withApps(storeApp({ icon: 'http://jgb.solutions/x.svg' })))[0]?.icon).toBeNull()
    expect(parseApps(withApps(storeApp({ icon: 'https://jgb.solutions/x.gif' })))[0]?.icon).toBeNull()
  })

  test('otherApps leaves out the current product, and taglines follow the screen language', () => {
    const apps = parseApps(withApps(storeApp(), storeApp({ id: 'jgb-tools', product: 'jgb-tools', name: 'Tools' })))
    expect(otherApps(apps, 'on-air').map((a) => a.id)).toEqual(['jgb-tools'])
    const [onAir] = apps
    expect(onAir && productTagline(onAir, 'fr-CA')).toBe('TV, radio, podcasts en direct')
    expect(onAir && productTagline(onAir, 'es')).toBe('Live TV, radio and podcasts')
  })
})

describe('fetchProductsFeed', () => {
  test('returns the websites and the apps from one request', async () => {
    let calls = 0
    const fetchImpl = (async () => {
      calls++
      return new Response(JSON.stringify(withApps(storeApp())))
    }) as unknown as typeof fetch
    const { products, apps } = await fetchProductsFeed({ fetch: fetchImpl })
    expect(products.map((p) => p.id)).toEqual(['musivo'])
    expect(apps.map((a) => a.id)).toEqual(['on-air'])
    expect(calls).toBe(1)
  })

  test('gives no apps for an older feed, and fails like fetchProducts on a bad one', async () => {
    const respond = (body: string, init: ResponseInit = {}) => (async () => new Response(body, init)) as unknown as typeof fetch
    expect((await fetchProductsFeed({ fetch: respond(JSON.stringify(feed(product()))) })).apps).toEqual([])
    expect(fetchProductsFeed({ fetch: respond('{}', { status: 500 }) })).rejects.toThrow(/500/)
    expect(fetchProductsFeed({ fetch: respond('{}') })).rejects.toThrow(/version: 1/)
  })
})

describe('a product’s Amazon Appstore page', () => {
  const app = { scheme: 'onair', ios: 'solutions.jgb.onair', android: 'solutions.jgb.onair', appStore: null, googlePlay: null }
  const parsed = (amazonAppstore: unknown) =>
    parseProductsFeed({
      version: 1,
      products: [
        {
          id: 'on-air',
          name: 'OnAir',
          tagline: 'Live',
          url: 'https://on-air.jgb.solutions/',
          kind: 'web-app',
          app: { ...app, amazonAppstore },
        },
      ],
    })[0]?.app?.amazonAppstore

  test('is kept when it is the US store page', () => {
    expect(parsed('https://www.amazon.com/dp/B0HXT5TVJM')).toBe('https://www.amazon.com/dp/B0HXT5TVJM')
  })
  test('is left out otherwise', () => {
    for (const url of [undefined, null, 'https://www.amazon.fr/dp/B0', 'https://www.amazon.com.evil.example/dp/B0', 'javascript:alert(1)'])
      expect(parsed(url)).toBeUndefined()
  })
})
