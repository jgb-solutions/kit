/**
 * JGB Solutions' products feed: the list every JGB app shows on its "More from JGB Solutions" screen.
 * The list lives in the jgb-solutions repo and is published at PRODUCTS_FEED_URL. Everything here is
 * plain TypeScript with `fetch`, so the website's server, a build script and the Expo app share it.
 */
import { MAX_BYTES, TIMEOUT_MS } from './limits'

export const PRODUCTS_FEED_URL = 'https://jgb.solutions/products.json'

const KINDS = ['web-app', 'game', 'media'] as const
export type JgbProductKind = (typeof KINDS)[number]

export type JgbProduct = {
  /** The product's id in the feed (`top-facts`, `musivo`…): what an app passes to hide itself. */
  id: string
  name: string
  /** In English. For the screen's language, use `productTagline(product, locale)`. */
  tagline: string
  /**
   * The tagline in other languages, keyed by language code (`fr`, `es`…), from the feed's optional
   * `taglines` map. Missing for an older feed, and on products an app builds by hand.
   */
  taglines?: Readonly<Record<string, string>>
  /** Its website, always https. */
  url: string
  kind: JgbProductKind
  /** The group it's listed under, in English ("Entertainment", "Games"…); apps translate the known ones. */
  category: string
  /** Its square icon (https, SVG or PNG), or null. */
  icon: string | null
  /** Its mobile app, when it has one, or null. */
  app: JgbApp | null
}

/**
 * A product's mobile app: the link scheme that opens it when it's installed (`musivo` for `musivo://`),
 * its iOS bundle id and Android package, and its store pages once it's published (null until then).
 */
export type JgbApp = {
  scheme: string
  ios: string
  android: string
  appStore: string | null
  googlePlay: string | null
  /** Its US Amazon Appstore page; absent when it isn't there. */
  amazonAppstore?: string
}

/** Groups for products from an older feed without categories. */
const KIND_CATEGORY: Record<JgbProductKind, string> = { 'web-app': 'Apps', game: 'Games', media: 'Media' }

/**
 * Schemes the phone itself handles: a feed that named one would dial, text, open files or another
 * app's intent instead of a JGB app. Refused, so the worst a bad feed can do is link to a website.
 */
const SYSTEM_SCHEMES = new Set([
  'http',
  'https',
  'file',
  'content',
  'data',
  'javascript',
  'about',
  'blob',
  'intent',
  'market',
  'itms',
  'itms-apps',
  'itms-services',
  'tel',
  'telprompt',
  'sms',
  'smsto',
  'mms',
  'mailto',
  'facetime',
  'facetime-audio',
  'geo',
  'maps',
  'app-settings',
  'prefs',
  'shortcuts',
  'exp',
  'exps',
])

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isKind = (value: unknown): value is JgbProductKind => KINDS.some((kind) => kind === value)
const matches = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value)

/** An absolute https URL whose host is a real name (no credentials, no port tricks), or null. */
export function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return null
  return value
}

const storeUrl = (value: unknown, prefix: string): string | null => {
  const url = safeHttpsUrl(value)
  return url?.startsWith(prefix) ? url : null
}

/** The optional `app` field; anything malformed counts as "no app", so a bad entry never breaks the list. */
function parseApp(value: unknown): JgbApp | null {
  if (!isRecord(value)) return null
  const { scheme, ios, android } = value
  if (
    !matches(scheme, /^[a-z][a-z0-9+.-]{1,31}$/) ||
    SYSTEM_SCHEMES.has(scheme) ||
    !matches(ios, /^[a-z0-9]+(\.[a-z0-9-]+)+$/i) ||
    !matches(android, /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/)
  )
    return null
  // Amazon's badge may only link to the US store page.
  const amazonAppstore = storeUrl(value.amazonAppstore, 'https://www.amazon.com/dp/')
  return {
    ...(amazonAppstore ? { amazonAppstore } : {}),
    scheme,
    ios,
    android,
    appStore: storeUrl(value.appStore, 'https://apps.apple.com/'),
    googlePlay: storeUrl(value.googlePlay, 'https://play.google.com/store/apps/details?id='),
  }
}

const TAGLINE_MAX = 160
const MAX_TAGLINES = 16

/**
 * The optional `taglines` map: language codes ("fr", "es") to non-empty text, each cut to the English
 * tagline's 160 characters. A malformed map or entry is left out (the English tagline shows instead),
 * so a bad translation never breaks the list.
 */
function parseTaglines(value: unknown): Record<string, string> {
  const taglines: Record<string, string> = {}
  if (!isRecord(value)) return taglines
  for (const [code, text] of Object.entries(value).slice(0, MAX_TAGLINES)) {
    if (/^[a-z]{2,3}$/.test(code) && typeof text === 'string' && text.trim() !== '') taglines[code] = text.trim().slice(0, TAGLINE_MAX)
  }
  return taglines
}

/**
 * A product's tagline in `locale` ("fr", "es-MX"): the feed's translation for that language (or its
 * main language), else the English tagline.
 */
export function productTagline(product: Pick<JgbProduct, 'tagline' | 'taglines'>, locale: string | undefined): string {
  const taglines = product.taglines
  if (!taglines || !locale) return product.tagline
  for (const code of [locale.toLowerCase(), locale.toLowerCase().split(/[-_]/)[0] ?? '']) {
    const text = Object.hasOwn(taglines, code) ? taglines[code] : undefined
    if (typeof text === 'string' && text !== '') return text
  }
  return product.tagline
}

function text(record: Record<string, unknown>, key: string, max: number): string {
  const value = record[key]
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`products feed: "${key}" must be a non-empty string`)
  return value.trim().slice(0, max)
}

/** Checks a products feed (version 1) and returns its products. Throws if anything is off. */
export function parseProductsFeed(feed: unknown): JgbProduct[] {
  if (!isRecord(feed) || feed.version !== 1 || !Array.isArray(feed.products)) {
    throw new Error('products feed: expected { version: 1, products: [...] }')
  }
  if (feed.products.length > 200) throw new Error('products feed: more than 200 products')
  const seen = new Set<string>()
  return feed.products.map((item: unknown) => {
    if (!isRecord(item)) throw new Error('products feed: each product must be an object')
    const id = text(item, 'id', 64)
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`products feed: bad id "${id}"`)
    if (seen.has(id)) throw new Error(`products feed: "${id}" is listed twice`)
    seen.add(id)
    const url = safeHttpsUrl(item.url)
    if (!url) throw new Error(`products feed: "${String(item.url)}" isn't an https URL`)
    if (!isKind(item.kind)) throw new Error(`products feed: unknown kind "${String(item.kind)}"`)
    const icon = safeHttpsUrl(item.icon)
    return {
      id,
      name: text(item, 'name', 80),
      tagline: text(item, 'tagline', TAGLINE_MAX),
      taglines: parseTaglines(item.taglines),
      url,
      kind: item.kind,
      category: typeof item.category === 'string' && item.category.trim() ? item.category.trim().slice(0, 40) : KIND_CATEGORY[item.kind],
      icon: icon && /\.(svg|png)$/.test(new URL(icon).pathname) ? icon : null,
      app: parseApp(item.app),
    }
  })
}

/**
 * One of our mobile apps from the feed's optional `apps` list (the "Apps" section, next to the
 * websites in `products`): only apps live in a store are listed, each linked to its website by
 * `product` (that product's id).
 */
export type JgbStoreApp = {
  id: string
  /** The id of its website in the feed's `products`. */
  product: string
  name: string
  /** In English. For the screen's language, use `productTagline(app, locale)`. */
  tagline: string
  taglines: Readonly<Record<string, string>>
  /** Its square icon (https, SVG or PNG), or null. */
  icon: string | null
  /** Its store pages, in the order to show their badges: at least one (apps with none are left out). */
  stores: readonly JgbAppStoreLink[]
}

/** A store an app can be listed in. Unknown stores in the feed are left out, so new ones are safe to add. */
export type JgbAppStore = 'googlePlay' | 'appStore' | 'galaxyStore' | 'amazonAppstore'
export type JgbAppStoreLink = { store: JgbAppStore; url: string }

/** The start of a real app page on each store; a link elsewhere is dropped. */
export const APP_STORE_PREFIXES: Readonly<Record<JgbAppStore, readonly string[]>> = {
  googlePlay: ['https://play.google.com/store/apps/details?id='],
  appStore: ['https://apps.apple.com/'],
  galaxyStore: ['https://galaxystore.samsung.com/detail/'],
  amazonAppstore: ['https://www.amazon.com/dp/', 'https://www.amazon.com/gp/mas/dl/android?p='],
}

const MAX_APPS = 50
const MAX_CATEGORIES = 50
const LANGUAGE = /^[a-z]{2,3}$/

const isStore = (value: unknown): value is JgbAppStore => typeof value === 'string' && Object.hasOwn(APP_STORE_PREFIXES, value)

/** An app's `stores`: known stores with a real store page, each once, in feed order. */
function parseStores(value: unknown): JgbAppStoreLink[] {
  if (!Array.isArray(value)) return []
  const stores: JgbAppStoreLink[] = []
  for (const item of value.slice(0, 16)) {
    if (!isRecord(item) || !isStore(item.store)) continue
    const store = item.store
    if (stores.some((s) => s.store === store)) continue
    const url = APP_STORE_PREFIXES[store].map((prefix) => storeUrl(item.url, prefix)).find(Boolean)
    if (url) stores.push({ store, url })
  }
  return stores
}

/** A non-empty string cut to `max` characters, or null (apps are optional: nothing here throws). */
const optionalText = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : null

/**
 * Reads the feed's optional `apps` list. It never throws: a feed without it (an older one), or with
 * something malformed there, gives the apps that do check out, so the websites always still show.
 * An app is left out when its id, product, name or tagline is missing or bad, when its id repeats,
 * or when no entry of its `stores` is a known store with a real store page (APP_STORE_PREFIXES).
 * Unknown stores, bad links and a repeated store are dropped from `stores`.
 */
export function parseApps(feed: unknown): JgbStoreApp[] {
  if (!isRecord(feed) || !Array.isArray(feed.apps)) return []
  const seen = new Set<string>()
  const apps: JgbStoreApp[] = []
  for (const item of feed.apps.slice(0, MAX_APPS)) {
    if (!isRecord(item)) continue
    const id = optionalText(item.id, 64)
    const product = optionalText(item.product, 64)
    const name = optionalText(item.name, 80)
    const tagline = optionalText(item.tagline, TAGLINE_MAX)
    if (!id || !product || !name || !tagline) continue
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !/^[a-z0-9][a-z0-9-]*$/.test(product) || seen.has(id)) continue
    const stores = parseStores(item.stores)
    if (stores.length === 0) continue
    const icon = safeHttpsUrl(item.icon)
    seen.add(id)
    apps.push({
      id,
      product,
      name,
      tagline,
      taglines: parseTaglines(item.taglines),
      icon: icon && /\.(svg|png)$/.test(new URL(icon).pathname) ? icon : null,
      stores,
    })
  }
  return apps
}

/** Every app except the one belonging to the product showing the list. */
export const otherApps = <App extends Pick<JgbStoreApp, 'product'>>(apps: readonly App[], currentProductId: string): App[] =>
  apps.filter((app) => app.product !== currentProductId)

/** The categories' names in other languages, by the English name products carry: `{ Games: { fr: 'Jeux' } }`. */
export type JgbCategoryNames = Readonly<Record<string, Readonly<Record<string, string>>>>

/**
 * Reads the feed's optional `categories`, or the ones from a saved copy. It never throws: an older feed gives none, and a malformed
 * name is left out.
 */
export function parseCategoryNames(feed: unknown): JgbCategoryNames {
  if (!isRecord(feed) || !isRecord(feed.categories)) return {}
  const categories = Object.entries(feed.categories).slice(0, MAX_CATEGORIES)
  return Object.fromEntries(
    categories.flatMap(([category, entry]) => {
      // The feed has them under `names`; a saved copy has them directly, and nothing else beside them
      const direct = isRecord(entry) && Object.keys(entry).every((code) => LANGUAGE.test(code)) ? entry : {}
      const names = isRecord(entry) && isRecord(entry.names) ? entry.names : direct
      const good = Object.entries(names).flatMap(([code, name]) => {
        const text = optionalText(name, 40)
        return text && LANGUAGE.test(code) ? [[code, text] as const] : []
      })
      const key = optionalText(category, 40)
      return key && good.length > 0 ? [[key, Object.fromEntries(good.slice(0, MAX_TAGLINES))] as const] : []
    }),
  )
}

/** Products grouped by category, in the order categories first appear in the feed. */
export function byCategory<Product extends Pick<JgbProduct, 'category'>>(
  products: readonly Product[],
): { category: string; products: Product[] }[] {
  const groups = new Map<string, Product[]>()
  for (const product of products) groups.set(product.category, [...(groups.get(product.category) ?? []), product])
  return [...groups].map(([category, items]) => ({ category, products: items }))
}

/** Every product except the app showing the list. */
export const otherProducts = <Product extends Pick<JgbProduct, 'id'>>(products: readonly Product[], currentId: string): Product[] =>
  products.filter((product) => product.id !== currentId)

/** The part of `fetch` used here: the global one, or a test's own function without a cast. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export type FetchProductsOptions = {
  /** Defaults to PRODUCTS_FEED_URL. */
  url?: string
  /** Defaults to 8 seconds. */
  timeoutMs?: number
  /** Cancels the request (a screen that closes). */
  signal?: AbortSignal
  /** Defaults to the global `fetch`. */
  fetch?: Fetch
}

/** Reads the live feed's JSON, with the limits fetchProducts describes. */
async function fetchFeed(options: FetchProductsOptions): Promise<unknown> {
  const { url = PRODUCTS_FEED_URL, timeoutMs = TIMEOUT_MS, signal, fetch: fetchImpl = fetch } = options
  if (!safeHttpsUrl(url)) throw new Error('products feed: the feed URL must be https')
  // A plain controller and timer: Hermes (React Native) has neither AbortSignal.timeout nor AbortSignal.any.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const stop = () => controller.abort()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', stop)
  try {
    // 'manual', never 'error': Cloudflare Workers refuse 'error' before sending anything, unless their
    // compatibility date is 2026-12-22 or later. A redirect then comes back as it is (3xx, or an opaque
    // answer with status 0 in a browser), and isn't a 200, so it's refused here on every runtime.
    const response = await fetchImpl(url, { headers: { accept: 'application/json' }, redirect: 'manual', signal: controller.signal })
    if (response.status !== 200) {
      await response.body?.cancel()
      throw new Error(`products feed: HTTP ${response.status}`)
    }
    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > MAX_BYTES) throw new Error('products feed: too large')
    const body = await response.text()
    if (body.length > MAX_BYTES) throw new Error('products feed: too large')
    return JSON.parse(body) as unknown
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/**
 * Reads the live feed and returns its products. Throws on a network error, a timeout, a status other
 * than 200, a redirect, a body over 256 KB or a feed that doesn't parse. Callers keep a fallback.
 */
export async function fetchProducts(options: FetchProductsOptions = {}): Promise<JgbProduct[]> {
  return parseProductsFeed(await fetchFeed(options))
}

export type ProductsFeed = { products: JgbProduct[]; apps: JgbStoreApp[]; categories: JgbCategoryNames }

/**
 * Reads the live feed and returns its sections: the websites (`products`, checked like
 * fetchProducts, so it throws the same way), the apps live in a store (`apps`) and the categories'
 * names in other languages (`categories`). The last two are optional: empty for an older feed, never
 * a reason to throw.
 */
export async function fetchProductsFeed(options: FetchProductsOptions = {}): Promise<ProductsFeed> {
  const feed = await fetchFeed(options)
  return { products: parseProductsFeed(feed), apps: parseApps(feed), categories: parseCategoryNames(feed) }
}
