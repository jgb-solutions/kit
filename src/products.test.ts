import { describe, expect, test } from 'bun:test'
import { LOCALES } from './i18n'
import {
  byCategory,
  fetchProducts,
  jgbLogoSvg,
  otherProducts,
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
    expect(seen?.redirect).toBe('error')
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
