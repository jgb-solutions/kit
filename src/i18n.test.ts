import { describe, expect, test } from 'bun:test'
import {
  alternates,
  checkCatalog,
  cldrPluralCategory,
  createTranslator,
  defineCatalog,
  defineLocales,
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  LOCALE_NAMES,
  LOCALES,
  localeFromPath,
  localizedPath,
  negotiate,
  stripLocale,
  defaultLocaleRedirect,
  suggestLocale,
  switchTarget,
  type Catalog,
  type MessageKey,
} from './i18n'

const en = {
  home: { title: 'Welcome', greeting: 'Hello, {name}!' },
  items: { count: { one: '{count} item', other: '{count} items' } },
  cart: { owner: { one: '{owner} has {count} song', other: '{owner} has {count} songs' } },
} as const

const fr: Catalog<typeof en> = {
  home: { title: 'Bienvenue', greeting: 'Bonjour, {name} !' },
  items: { count: { one: '{count} article', other: '{count} articles', many: '{count} d’articles' } },
  cart: { owner: { one: '{owner} a {count} chanson', other: '{owner} a {count} chansons' } },
}

describe('locales', () => {
  test('constants', () => {
    expect(LOCALES).toEqual(['en', 'fr', 'es', 'ht'])
    expect(DEFAULT_LOCALE).toBe('en')
    expect(LOCALE_COOKIE).toBe('locale')
    expect(LOCALE_NAMES).toEqual({ en: 'English', fr: 'Français', es: 'Español', ht: 'Kreyòl ayisyen' })
  })
  test('isLocale', () => {
    expect(isLocale('fr')).toBe(true)
    expect(isLocale('de')).toBe(false)
    expect(isLocale(undefined)).toBe(false)
    expect(isLocale(3)).toBe(false)
  })
})

describe('paths', () => {
  test('localeFromPath', () => {
    expect(localeFromPath('/fr')).toBe('fr')
    expect(localeFromPath('/fr/')).toBe('fr')
    expect(localeFromPath('/fr/x')).toBe('fr')
    expect(localeFromPath('/ht/x?a=1')).toBe('ht')
    expect(localeFromPath('/en/x')).toBe('en')
    expect(localeFromPath('/french')).toBe('en')
    expect(localeFromPath('/')).toBe('en')
  })
  test('defaultLocaleRedirect', () => {
    expect(defaultLocaleRedirect('/en')).toBe('/')
    expect(defaultLocaleRedirect('/en/')).toBe('/')
    expect(defaultLocaleRedirect('/en/privacy')).toBe('/privacy')
    expect(defaultLocaleRedirect('/en/a/b?x=1#h')).toBe('/a/b?x=1#h')
    expect(defaultLocaleRedirect('/en?x=1')).toBe('/?x=1')
    expect(defaultLocaleRedirect('/english')).toBeNull()
    expect(defaultLocaleRedirect('/fr/privacy')).toBeNull()
    expect(defaultLocaleRedirect('/')).toBeNull()
    expect(defaultLocaleRedirect('/privacy/en')).toBeNull()
  })

  test('stripLocale', () => {
    expect(stripLocale('/fr')).toBe('/')
    expect(stripLocale('/fr/')).toBe('/')
    expect(stripLocale('/fr/about')).toBe('/about')
    expect(stripLocale('/about')).toBe('/about')
    expect(stripLocale('/french')).toBe('/french')
    expect(stripLocale('/fr/a?x=1#h')).toBe('/a?x=1#h')
    expect(stripLocale('/fr?x=1')).toBe('/?x=1')
    expect(stripLocale('about')).toBe('/about')
  })
  test('localizedPath', () => {
    expect(localizedPath('/', 'fr')).toBe('/fr')
    expect(localizedPath('/fr/about', 'es')).toBe('/es/about')
    expect(localizedPath('/about', 'en')).toBe('/about')
    expect(localizedPath('/fr/about', 'en')).toBe('/about')
    expect(localizedPath('/about?x=1#h', 'ht')).toBe('/ht/about?x=1#h')
    expect(localizedPath('/?x=1', 'fr')).toBe('/fr?x=1')
  })
  test('paths never leave the site', () => {
    expect(stripLocale('/fr//evil.com')).toBe('/evil.com')
    expect(stripLocale('//evil.com')).toBe('/evil.com')
    expect(stripLocale('/fr/\\evil.com')).toBe('/evil.com')
    expect(stripLocale('/\\evil.com')).toBe('/evil.com')
    expect(stripLocale('/fr///a?b=1#c')).toBe('/a?b=1#c')
    expect(localizedPath('/fr//evil.com', 'en')).toBe('/evil.com')
    expect(localizedPath('//evil.com', 'en')).toBe('/evil.com')
    expect(localizedPath('/fr/\\evil.com', 'en')).toBe('/evil.com')
    expect(localizedPath('/\\evil.com', 'es')).toBe('/es/evil.com')
    expect(localizedPath('/fr///a?b=1#c', 'en')).toBe('/a?b=1#c')
    expect(defaultLocaleRedirect('/en//evil.com')).toBe('/evil.com')
    expect(defaultLocaleRedirect('/en/\\evil.com')).toBe('/evil.com')
    const inputs = [
      '/fr//evil.com',
      '//evil.com',
      '/fr/\\evil.com',
      '/\\evil.com',
      '/fr///a?b=1#c',
      '/',
      '/fr',
      '/about',
      '///',
      '\\\\x',
      '/fr/\\/\\x',
    ]
    for (const input of inputs) {
      for (const locale of ['en', 'fr', 'es', 'ht'] as const) {
        for (const out of [stripLocale(input), localizedPath(input, locale)]) {
          expect(out === '/' || /^\/[^/\\]/.test(out)).toBe(true)
        }
      }
    }
  })
  test('alternates', () => {
    expect(alternates('/fr/about', 'https://example.com/')).toEqual([
      { hreflang: 'en', href: 'https://example.com/about' },
      { hreflang: 'fr', href: 'https://example.com/fr/about' },
      { hreflang: 'es', href: 'https://example.com/es/about' },
      { hreflang: 'ht', href: 'https://example.com/ht/about' },
      { hreflang: 'x-default', href: 'https://example.com/about' },
    ])
  })
})

describe('negotiation', () => {
  test('negotiate', () => {
    expect(negotiate('fr-CA,fr;q=0.9,en;q=0.8')).toBe('fr')
    expect(negotiate('ES-mx')).toBe('es')
    expect(negotiate('ht-HT')).toBe('ht')
    expect(negotiate('de,en;q=0.5,fr;q=0.8')).toBe('fr')
    expect(negotiate('fr;q=0.5,es;q=0.5')).toBe('fr')
    expect(negotiate('fr;q=0,es;q=0.1')).toBe('es')
    expect(negotiate('fr;q=abc, es;q=2, ;;, ***')).toBe('en')
    expect(negotiate('de,ja')).toBe('en')
    expect(negotiate('')).toBe('en')
    expect(negotiate(null)).toBe('en')
    expect(negotiate(undefined)).toBe('en')
  })
  test('suggestLocale', () => {
    expect(suggestLocale({ acceptLanguage: 'fr', current: 'en', chosen: undefined })).toBe('fr')
    expect(suggestLocale({ acceptLanguage: 'fr', current: 'fr', chosen: null })).toBeNull()
    expect(suggestLocale({ acceptLanguage: 'fr', current: 'en', chosen: 'en' })).toBeNull()
    expect(suggestLocale({ acceptLanguage: 'fr', current: 'en', chosen: 'xx' })).toBe('fr')
    expect(suggestLocale({ acceptLanguage: null, current: 'es', chosen: undefined })).toBe('en')
  })
  test('switchTarget: a prefixed address is always honoured', () => {
    for (const current of ['fr', 'es', 'ht'])
      for (const chosen of [undefined, 'en', 'es', 'xx'])
        expect(switchTarget({ current, chosen, acceptLanguage: 'es,en', fromOwnSite: false })).toBeNull()
  })
  test('switchTarget: on an unprefixed address, a saved choice, then the referrer, then the browser', () => {
    expect(switchTarget({ current: 'en', chosen: 'fr', acceptLanguage: 'es' })).toBe('fr')
    expect(switchTarget({ current: 'en', chosen: 'fr', acceptLanguage: 'es', fromOwnSite: true })).toBe('fr')
    expect(switchTarget({ current: 'en', chosen: 'en', acceptLanguage: 'fr' })).toBeNull()
    expect(switchTarget({ current: 'en', chosen: undefined, acceptLanguage: 'fr', fromOwnSite: true })).toBeNull()
    expect(switchTarget({ current: 'en', chosen: undefined, acceptLanguage: 'fr-CA,en;q=0.8' })).toBe('fr')
    expect(switchTarget({ current: 'en', chosen: null, acceptLanguage: 'en-US,fr' })).toBeNull()
    expect(switchTarget({ current: 'en', chosen: undefined, acceptLanguage: 'de,ja' })).toBeNull()
    expect(switchTarget({ current: 'en', chosen: undefined, acceptLanguage: null })).toBeNull()
    // A remembered language the project doesn't offer counts as none: the browser decides.
    expect(switchTarget({ current: 'en', chosen: 'xx', acceptLanguage: 'es' })).toBe('es')
  })
})

describe('translator', () => {
  test('typed keys and params (compile-time checks)', () => {
    const t = createTranslator('en', en)
    const key: MessageKey<typeof en> = 'items.count'
    expect(key).toBe('items.count')
    expect(t('home.title')).toBe('Welcome')
    expect(t('home.greeting', { name: 'Ana' })).toBe('Hello, Ana!')
    // @ts-expect-error: not a key of the catalog
    t('home.nope')
    // @ts-expect-error: this key needs params
    t('home.greeting')
    // @ts-expect-error: the placeholder is `name`
    t('home.greeting', { nom: 'Ana' })
    // @ts-expect-error: plurals need count
    t('items.count', {})
    // @ts-expect-error: plural params also require the other placeholders
    t('cart.owner', { count: 1 })
    expect(t('cart.owner', { count: 1, owner: 'Jo' })).toBe('Jo has 1 song')
  })
  test('translations are typed against the source', () => {
    // @ts-expect-error: a missing key
    const missing: Catalog<typeof en> = { home: { title: 'x' }, items: en.items, cart: en.cart }
    // @ts-expect-error: an extra key
    const extra: Catalog<typeof en> = { ...fr, home: { title: 'x', greeting: 'y', more: 'z' } }
    // @ts-expect-error: defineCatalog rejects an extra key too
    defineCatalog<typeof en>()({ ...fr, extra: 'x' })
    expect([missing, extra]).toHaveLength(2)
    expect(defineCatalog<typeof en>()(fr)).toBe(fr)
  })
  test('plurals in en and fr', () => {
    const tEn = createTranslator('en', en)
    expect(tEn('items.count', { count: 1 })).toBe('1 item')
    expect(tEn('items.count', { count: 0 })).toBe('0 items')
    expect(tEn('items.count', { count: 1234 })).toBe('1,234 items')
    const tFr = createTranslator('fr', fr, en)
    expect(tFr('items.count', { count: 0 })).toBe('0 article')
    expect(tFr('items.count', { count: 1 })).toBe('1 article')
    expect(tFr('items.count', { count: 2 })).toBe('2 articles')
    expect(tFr('home.greeting', { name: 'Ana' })).toBe('Bonjour, Ana !')

    // Only the active language's catalog, typed by the source (what a website sends to the browser).
    const tFrOnly = createTranslator<typeof en>('fr', fr)
    expect(tFrOnly('items.count', { count: 2 })).toBe('2 articles')
    // @ts-expect-error: the key must exist in the English source
    tFrOnly('items.nope')
  })
  test('falls back to en for an empty leaf, then to the key', () => {
    const partial: Catalog<typeof en> = { ...fr, home: { title: '', greeting: 'Bonjour, {name} !' } }
    const t = createTranslator('fr', partial, en)
    expect(t('home.title')).toBe('Welcome')
    // @ts-expect-error: an incomplete catalog is a type error; at runtime the fallback still answers
    const bare = createTranslator('fr', { home: { title: 'Bienvenue' } }, en)
    expect(bare('home.greeting', { name: 'Ana' })).toBe('Hello, Ana!')
    const none = createTranslator('en', { a: 'x' } as const)
    // @ts-expect-error: not a key, so the key itself comes back
    expect(none('home.title')).toBe('home.title')
  })
  test('unknown placeholders stay, other categories fall back to other', () => {
    const t = createTranslator('ht', { a: '{x} and {y}', n: { one: '{count}!', other: '{count} yo' } } as const)
    // @ts-expect-error: {y} is missing, which the types forbid; at runtime it is left as-is
    expect(t('a', { x: 1 })).toBe('1 and {y}')
    expect(t('n', { count: 5 })).toBe('5 yo')
  })
})

describe('checkCatalog', () => {
  test('a good translation has no problems', () => {
    expect(checkCatalog(en, fr)).toEqual([])
  })
  test('reports each kind of problem with the key', () => {
    const bad = {
      home: { title: '', greeting: 'Bonjour {nom}', stray: 'x' },
      items: { count: { one: '{count} article' } },
      cart: { owner: { one: 'a {count}', other: '{owner}: {count}', odd: 'x' } },
    }
    const problems = checkCatalog(en, bad)
    expect(problems).toContain('home.title: empty string')
    expect(problems.find((p) => p.startsWith('home.greeting: placeholders differ'))).toBeDefined()
    expect(problems).toContain('home.stray: extra key')
    expect(problems.find((p) => p.startsWith('items.count: plural object must have an "other"'))).toBeDefined()
    expect(problems.find((p) => p.startsWith('cart.owner.one: placeholders differ'))).toBeDefined()
    expect(problems).toContain('cart.owner.odd: unknown plural category')
    expect(checkCatalog(en, { home: en.home, items: en.items })).toContain('cart: missing key')
    expect(checkCatalog(en, { ...en, home: 'flat' })).toContain('home: expected a group of messages, found a string')
  })
})

describe('cldrPluralCategory (engines without Intl.PluralRules)', () => {
  const samples = [
    ...Array.from({ length: 1201 }, (_, index) => index),
    ...[0.1, 0.5, 0.999, 1.0001, 1.5, 2.5, 3.25, 10.5, 99.9, 100.01, 1_000_000.5],
    ...[1_000_000, 2_000_000, 10_000_000, 1_000_001, 999_999, 100_000_000],
    ...[-1, -2, -3, -11, -1.5],
  ]

  for (const locale of ['en', 'fr', 'es', 'pt', 'pt-BR', 'pt-PT', 'ar', 'en-US', 'fr-CA']) {
    test(`matches Intl.PluralRules for ${locale}`, () => {
      const rules = new Intl.PluralRules(locale)
      for (const n of samples) expect(`${n}: ${cldrPluralCategory(locale, n)}`).toBe(`${n}: ${rules.select(n)}`)
    })
  }

  test('Haitian Creole counts the French way (CLDR has no Creole plural data)', () => {
    const french = new Intl.PluralRules('fr')
    for (const n of samples) expect(cldrPluralCategory('ht', n)).toBe(french.select(n))
  })

  test('not-finite numbers are other', () => {
    expect(cldrPluralCategory('en', Number.NaN)).toBe('other')
    expect(cldrPluralCategory('ar', Number.POSITIVE_INFINITY)).toBe('other')
  })
})

describe('createTranslator without Intl.PluralRules or Intl.NumberFormat (Hermes on Android)', () => {
  const catalog = { items: { one: '{count} item', other: '{count} items' } }
  const french = { items: { one: '{count} élément', other: '{count} éléments', many: '{count} d’éléments' } }

  function withoutIntl<T>(run: () => T): T {
    const { PluralRules, NumberFormat } = Intl
    const intl = Intl as { PluralRules?: unknown; NumberFormat?: unknown }
    delete intl.PluralRules
    delete intl.NumberFormat
    try {
      return run()
    } finally {
      Object.assign(Intl, { PluralRules, NumberFormat })
    }
  }

  test('picks plural forms with the CLDR fallback and prints plain numbers', () => {
    const texts = withoutIntl(() => {
      const en = createTranslator('en', catalog)
      const fr = createTranslator('fr', french)
      return [en('items', { count: 1 }), en('items', { count: 2500 }), fr('items', { count: 0 }), fr('items', { count: 1_000_000 })]
    })
    expect(texts).toEqual(['1 item', '2500 items', '0 élément', '1000000 d’éléments'])
    expect(typeof Intl.PluralRules).toBe('function')
  })

  test('Haitian Creole uses its one form for 1, with or without Intl', () => {
    const ht = { items: { one: '{count} atik', other: '{count} atik yo' } }
    expect(createTranslator('ht', ht)('items', { count: 1 })).toBe('1 atik')
    expect(withoutIntl(() => createTranslator('ht', ht)('items', { count: 1 }))).toBe('1 atik')
    expect(createTranslator('ht', ht)('items', { count: 2 })).toBe('2 atik yo')
  })
})

test('placeholders and keys read own properties only, never built-ins', () => {
  const messages = { hi: 'Hi {constructor} {name}' } as const
  const t = createTranslator('en', messages) as (key: string, params?: Record<string, string | number>) => string
  expect(t('hi', { name: 'Ana' })).toBe('Hi {constructor} Ana')
  expect(t('toString')).toBe('toString')
  expect(t('hi.constructor')).toBe('hi.constructor')
})

describe('defineLocales', () => {
  const three = defineLocales({ locales: ['en', 'fr', 'es'], defaultLocale: 'en' })
  test("switchTarget uses only the project's languages", () => {
    expect(three.switchTarget({ current: 'en', chosen: 'ht', acceptLanguage: 'ht,es;q=0.5' })).toBe('es')
    expect(three.switchTarget({ current: 'en', chosen: undefined, acceptLanguage: 'ht' })).toBeNull()
  })

  test('the set, its default and its names', () => {
    expect(three.LOCALES).toEqual(['en', 'fr', 'es'])
    expect(three.DEFAULT_LOCALE).toBe('en')
    expect(three.LOCALE_NAMES).toEqual({ en: 'English', fr: 'Français', es: 'Español' })
    expect(three.isLocale('fr')).toBe(true)
    expect(three.isLocale('ht')).toBe(false)
    expect(three.isLocale('de')).toBe(false)
  })

  test('a language left out has no pages: its prefix is an ordinary path in the default language', () => {
    expect(three.localeFromPath('/ht/about')).toBe('en')
    expect(three.stripLocale('/ht/about?x=1')).toBe('/ht/about?x=1')
    expect(three.localizedPath('/ht/about', 'fr')).toBe('/fr/ht/about')
    expect(three.localeFromPath('/es/about')).toBe('es')
    expect(three.localizedPath('/es/about?x=1#top', 'en')).toBe('/about?x=1#top')
    expect(three.defaultLocaleRedirect('/en/about')).toBe('/about')
    expect(three.defaultLocaleRedirect('/ht/about')).toBeNull()
  })

  test('never a protocol-relative path, through a kept or an excluded prefix', () => {
    const attacks = [
      '//evil.com',
      '/\\evil.com',
      '/fr//evil.com',
      '/fr/\\evil.com',
      '/ht//evil.com',
      '/ht/\\evil.com',
      '///evil.com?x#y',
      '\\\\evil.com',
    ]
    for (const path of attacks) {
      const results = [
        three.stripLocale(path),
        ...three.LOCALES.map((locale) => three.localizedPath(path, locale)),
        three.defaultLocaleRedirect(`/en${path}`) ?? '/',
      ]
      for (const result of results) {
        expect(result.startsWith('/')).toBe(true)
        expect(result).not.toMatch(/^[/\\]{2}/)
      }
    }
    expect(three.stripLocale('/fr//evil.com')).toBe('/evil.com')
    expect(three.stripLocale('/ht//evil.com')).toBe('/ht//evil.com')
  })

  test('hreflang lists only the set, then x-default', () => {
    expect(three.alternates('/about', 'https://example.com/')).toEqual([
      { hreflang: 'en', href: 'https://example.com/about' },
      { hreflang: 'fr', href: 'https://example.com/fr/about' },
      { hreflang: 'es', href: 'https://example.com/es/about' },
      { hreflang: 'x-default', href: 'https://example.com/about' },
    ])
  })

  test('negotiation never offers a language left out', () => {
    expect(three.negotiate('ht')).toBe('en')
    expect(three.negotiate('ht, fr;q=0.5')).toBe('fr')
    expect(three.negotiate('ht-HT, es;q=0.4, fr;q=0.3')).toBe('es')
    expect(three.suggestLocale({ acceptLanguage: 'ht', current: 'fr', chosen: null })).toBe('en')
    // A cookie holding a language the project doesn't serve isn't a choice.
    expect(three.suggestLocale({ acceptLanguage: 'es', current: 'en', chosen: 'ht' })).toBe('es')
    expect(three.suggestLocale({ acceptLanguage: 'es', current: 'en', chosen: 'fr' })).toBeNull()
  })

  test('another language first: no prefix for it, /en for English', () => {
    const creoleFirst = defineLocales({ locales: ['ht', 'fr', 'en'], defaultLocale: 'ht' })
    expect(creoleFirst.localizedPath('/a', 'ht')).toBe('/a')
    expect(creoleFirst.localizedPath('/a', 'en')).toBe('/en/a')
    expect(creoleFirst.localeFromPath('/en/a')).toBe('en')
    expect(creoleFirst.localeFromPath('/a')).toBe('ht')
    expect(creoleFirst.defaultLocaleRedirect('/ht/a?x=1')).toBe('/a?x=1')
    expect(creoleFirst.defaultLocaleRedirect('/en/a')).toBeNull()
    expect(creoleFirst.alternates('/a', 'https://example.com').at(-1)).toEqual({ hreflang: 'x-default', href: 'https://example.com/a' })
    expect(creoleFirst.negotiate(null)).toBe('ht')
  })

  test('the narrowed type works with translators', () => {
    const locale = three.negotiate('es')
    const t = createTranslator(locale, { hi: 'hola' })
    expect(t('hi')).toBe('hola')
  })

  test('the top-level helpers keep all four languages', () => {
    expect(LOCALES).toEqual(['en', 'fr', 'es', 'ht'])
    expect(localeFromPath('/ht/a')).toBe('ht')
    expect(alternates('/a', 'https://example.com').map((link) => link.hreflang)).toEqual(['en', 'fr', 'es', 'ht', 'x-default'])
    expect(negotiate('ht')).toBe('ht')
  })

  test('refuses an empty list, a repeat, an unknown language or a default outside the list', () => {
    const parse = (json: string): { locales: readonly ('en' | 'fr')[]; defaultLocale: 'en' | 'fr' } => JSON.parse(json)
    expect(() => defineLocales(parse('{"locales":[],"defaultLocale":"en"}'))).toThrow()
    expect(() => defineLocales({ locales: ['en', 'en'], defaultLocale: 'en' })).toThrow()
    expect(() => defineLocales(parse('{"locales":["en","fr"],"defaultLocale":"es"}'))).toThrow()
    expect(() => defineLocales(parse('{"locales":["en","de"],"defaultLocale":"en"}'))).toThrow()
  })
})
