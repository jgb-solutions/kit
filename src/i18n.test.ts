import { describe, expect, test } from 'bun:test'
import {
  alternates,
  checkCatalog,
  createTranslator,
  defineCatalog,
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
