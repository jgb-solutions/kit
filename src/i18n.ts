/**
 * kit/i18n: four languages, one set of rules, for websites and Expo apps alike.
 * No imports and no runtime APIs beyond `Intl`, so it runs in browsers, Workers, Bun and Hermes.
 *
 * - Locales and paths: English has no prefix, the others live under /fr, /es and /ht. A project that
 *   serves fewer languages (or puts another first) gets the same helpers from defineLocales.
 * - Negotiation: from an Accept-Language header, to offer (never force) a language.
 * - Messages: nested catalogs, `{name}` placeholders, plurals, typed keys and typed params.
 */

export const LOCALES = ['en', 'fr', 'es', 'ht'] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = 'en'

/** Each language in its own words. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  ht: 'Kreyòl ayisyen',
}

/** Name of the cookie that remembers a visitor's choice. */
export const LOCALE_COOKIE = 'locale'

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && LOCALES.some((locale) => locale === value)
}

// ---------------------------------------------------------------------------------------------
// A project's own languages

/** The path and negotiation helpers, bound to one set of languages (see defineLocales). */
export type LocaleSet<L extends Locale> = {
  /** The project's languages, in its order. */
  readonly LOCALES: readonly L[]
  /** The language with no URL prefix, and the one x-default points to. */
  readonly DEFAULT_LOCALE: L
  /** Each of the project's languages in its own words. */
  readonly LOCALE_NAMES: Readonly<Record<L, string>>
  isLocale(value: unknown): value is L
  /** The language of a path: its first segment when that is one of the project's prefixes, else the default. */
  localeFromPath(path: string): L
  /** The path without the project's language prefix (query and hash kept). Always starts with "/". */
  stripLocale(path: string): string
  /** Where an address that spells out the default language should go ("/en/a" → "/a"); null otherwise. */
  defaultLocaleRedirect(path: string): string | null
  /** The path in another of the project's languages: any prefix is replaced; the default has none. */
  localizedPath(path: string, locale: L): string
  /** hreflang alternates for a page's <head>: one per project language, then x-default. */
  alternates(path: string, origin: string): { hreflang: string; href: string }[]
  /** The project language an Accept-Language header prefers (q-values; ties keep header order). */
  negotiate(acceptLanguage: string | null | undefined): L
  /** The project language a "view this page in X?" bar should offer, or null for no bar. */
  suggestLocale(opts: { acceptLanguage: string | null | undefined; current: L; chosen: string | null | undefined }): L | null
  /**
   * The language to move this page to, in the browser, or null to stay (see the top-level switchTarget).
   * Only the default language's (unprefixed) addresses ever move.
   */
  switchTarget(opts: SwitchTargetOptions): L | null
}

/** What switchTarget reads: the page, the remembered choice and the browser. */
export type SwitchTargetOptions = {
  /** The page's language, from its address. */
  current: string
  /** The remembered choice (the LOCALE_COOKIE cookie), if any. */
  chosen: string | null | undefined
  /** The browser's languages, as an Accept-Language value (`navigator.languages.join(',')`). */
  acceptLanguage: string | null | undefined
  /** The visitor came from another page of this site (same-origin referrer): they chose this language. */
  fromOwnSite?: boolean | undefined
}

/**
 * The same helpers for a project that serves only some of kit's languages, or puts another one first:
 *
 *   export const { LOCALES, isLocale, localeFromPath, localizedPath, alternates, negotiate, suggestLocale } =
 *     defineLocales({ locales: ['en', 'fr', 'es'], defaultLocale: 'en' })
 *   export type Locale = (typeof LOCALES)[number] // 'en' | 'fr' | 'es'
 *
 * A language left out has no pages: "/ht/a" is an unprefixed path in the default language (a 404 for
 * the app to answer), hreflang doesn't list it, and negotiation never offers it. Messages, plurals and
 * kit/i18n/names take the narrowed type as they are. Throws on an empty list, a repeat, or a default
 * that isn't in the list.
 */
export function defineLocales<const L extends Locale>(config: { locales: readonly L[]; defaultLocale: NoInfer<L> }): LocaleSet<L> {
  const locales = [...config.locales]
  const defaultLocale = config.defaultLocale
  if (locales.length === 0) throw new Error('defineLocales: at least one language')
  if (new Set(locales).size !== locales.length) throw new Error('defineLocales: a language is listed twice')
  if (!locales.every((locale) => isLocale(locale))) throw new Error('defineLocales: a language kit has no rules for')
  if (!locales.includes(defaultLocale)) throw new Error(`defineLocales: the default (${defaultLocale}) isn't in the list`)

  const isOwn = (value: unknown): value is L => typeof value === 'string' && locales.some((locale) => locale === value)
  const prefixed = (segment: string | undefined): segment is L => segment !== undefined && segment !== defaultLocale && isOwn(segment)

  const localeFromPath = (path: string): L => {
    const segment = firstSegment(splitPath(path).pathname)
    return prefixed(segment) ? segment : defaultLocale
  }
  const stripLocale = (path: string): string => {
    const { pathname, rest } = splitPath(path)
    const segment = firstSegment(pathname)
    if (!prefixed(segment)) return pathname + rest
    return sitePath(pathname.slice(segment.length + 1)) + rest
  }
  const defaultLocaleRedirect = (path: string): string | null => {
    const { pathname, rest } = splitPath(path)
    if (firstSegment(pathname) !== defaultLocale) return null
    return sitePath(pathname.slice(defaultLocale.length + 1)) + rest
  }
  const localizedPath = (path: string, locale: L): string => {
    const stripped = stripLocale(path)
    if (locale === defaultLocale) return stripped
    const { pathname, rest } = splitPath(stripped)
    return `/${locale}${pathname === '/' ? '' : pathname}${rest}`
  }
  const alternates = (path: string, origin: string): { hreflang: string; href: string }[] => {
    const base = origin.replace(/\/+$/, '')
    return [
      ...locales.map((locale) => ({ hreflang: locale, href: base + localizedPath(path, locale) })),
      { hreflang: 'x-default', href: base + localizedPath(path, defaultLocale) },
    ]
  }
  const negotiate = (acceptLanguage: string | null | undefined): L => {
    if (!acceptLanguage) return defaultLocale
    let best: L = defaultLocale
    let bestQuality = 0
    for (const part of acceptLanguage.split(',')) {
      const [tag = '', ...params] = part.split(';').map((piece) => piece.trim())
      if (!LANGUAGE_TAG.test(tag)) continue
      let quality = 1
      let malformed = false
      for (const param of params) {
        const match = /^q=(\d(?:\.\d{0,3})?)$/i.exec(param)
        const value = match?.[1] === undefined ? Number.NaN : Number(match[1])
        if (Number.isNaN(value) || value > 1) malformed = true
        else quality = value
      }
      if (malformed || quality <= 0) continue
      const primary = tag.split('-')[0]?.toLowerCase()
      if (isOwn(primary) && quality > bestQuality) {
        best = primary
        bestQuality = quality
      }
    }
    return best
  }
  const suggestLocale = (opts: { acceptLanguage: string | null | undefined; current: L; chosen: string | null | undefined }): L | null => {
    if (isOwn(opts.chosen)) return null
    const wanted = negotiate(opts.acceptLanguage)
    return wanted === opts.current ? null : wanted
  }

  const switchTarget = (opts: SwitchTargetOptions): L | null => {
    // A prefixed address is always honoured: a shared /fr link opens in French.
    if (opts.current !== defaultLocale) return null
    if (isOwn(opts.chosen)) return opts.chosen === defaultLocale ? null : opts.chosen
    if (opts.fromOwnSite) return null
    const wanted = negotiate(opts.acceptLanguage)
    return wanted === defaultLocale ? null : wanted
  }

  const names: Partial<Record<L, string>> = {}
  for (const locale of locales) names[locale] = LOCALE_NAMES[locale]
  const complete = (value: Partial<Record<L, string>>): value is Record<L, string> => locales.every((locale) => value[locale] !== undefined)
  if (!complete(names)) throw new Error('defineLocales: a language has no name')

  return {
    LOCALES: locales,
    DEFAULT_LOCALE: defaultLocale,
    LOCALE_NAMES: names,
    isLocale: isOwn,
    localeFromPath,
    stripLocale,
    defaultLocaleRedirect,
    localizedPath,
    alternates,
    negotiate,
    suggestLocale,
    switchTarget,
  }
}

/** kit's four languages, English first: what the top-level helpers below use. */
const ALL = defineLocales({ locales: LOCALES, defaultLocale: DEFAULT_LOCALE })

// ---------------------------------------------------------------------------------------------
// Paths (all four languages; a project with fewer uses defineLocales)

/**
 * One leading "/" and nothing else in front: a run of slashes or backslashes ("//evil.com", "/\\evil.com")
 * is collapsed, because browsers read both as a protocol-relative address that leaves the site.
 */
function sitePath(pathname: string): string {
  return `/${pathname.replace(/^[/\\]+/, '')}`
}

/** Splits "/fr/a?x=1#h" into the path ("/fr/a") and the rest ("?x=1#h"). */
function splitPath(path: string): { pathname: string; rest: string } {
  const cut = path.search(/[?#]/)
  const pathname = cut === -1 ? path : path.slice(0, cut)
  const rest = cut === -1 ? '' : path.slice(cut)
  return { pathname: sitePath(pathname), rest }
}

function firstSegment(pathname: string): string | undefined {
  return pathname.split('/')[1]
}

/** The language of a path: its first segment when that is /fr, /es or /ht, else English. */
export function localeFromPath(path: string): Locale {
  return ALL.localeFromPath(path)
}

/** The path without its /fr, /es or /ht prefix (query and hash kept). Always starts with "/". */
export function stripLocale(path: string): string {
  return ALL.stripLocale(path)
}

/**
 * Where an address that spells out English should go: "/en/privacy?x=1" → "/privacy?x=1", "/en" → "/".
 * English has no prefix, so a site answers /en/… with a 301 to this address. Null for every other
 * path ("/fr/a", "/english", "/"), which needs no redirect.
 */
export function defaultLocaleRedirect(path: string): string | null {
  return ALL.defaultLocaleRedirect(path)
}

/** The path in another language: any prefix is replaced; English has none. Query and hash kept. */
export function localizedPath(path: string, locale: Locale): string {
  return ALL.localizedPath(path, locale)
}

/** hreflang alternates for a page's <head>: one per language, then x-default (English). */
export function alternates(path: string, origin: string): { hreflang: string; href: string }[] {
  return ALL.alternates(path, origin)
}

// ---------------------------------------------------------------------------------------------
// Negotiation

const LANGUAGE_TAG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/

/** The supported language an Accept-Language header prefers (q-values; ties keep header order). */
export function negotiate(acceptLanguage: string | null | undefined): Locale {
  return ALL.negotiate(acceptLanguage)
}

/**
 * The language a "view this page in X?" bar should offer, or null for no bar: the visitor already
 * chose (the cookie holds a valid locale), or their browser's language is the page's.
 */
export function suggestLocale(opts: {
  acceptLanguage: string | null | undefined
  current: Locale
  chosen: string | null | undefined
}): Locale | null {
  return ALL.suggestLocale(opts)
}

/**
 * The language to move a page to, in the browser after it shows, or null to stay. Never a server
 * redirect: each address stays one cacheable page, and crawlers are never moved.
 *
 * - A prefixed address (/fr/…, /es/…) is always honoured, so a shared link opens in its language.
 * - On a default-language (unprefixed) address, a remembered choice wins (a cookie holding a language
 *   the project doesn't offer counts as none).
 * - Arriving from another page of the same site counts as a choice of this page's language.
 * - Otherwise the browser's preferred language decides; the default language stays.
 *
 * Remember the result (the LOCALE_COOKIE cookie) when you switch, so it happens once.
 */
export function switchTarget(opts: SwitchTargetOptions): Locale | null {
  return ALL.switchTarget(opts)
}

// ---------------------------------------------------------------------------------------------
// Messages

const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'] as const

/** A plural leaf: `one` and `other` always, the other CLDR categories when the language needs them. */
export type PluralMessage = {
  one: string
  other: string
  zero?: string
  two?: string
  few?: string
  many?: string
}

/** A catalog: nested plain objects whose leaves are strings or plural objects. */
export type Messages = { readonly [key: string]: string | PluralMessage | Messages }

/**
 * The shape of a translation, from the English source: same keys, `string` leaves.
 * Plural leaves become full `PluralMessage`s, so a language may add categories English lacks
 * (French `many`). A missing key is a type error, and so is an extra key in an object literal
 * (TypeScript's excess property check; see `defineCatalog`).
 */
export type Catalog<M> = {
  -readonly [K in keyof M]: M[K] extends string ? string : M[K] extends { readonly other: string } ? PluralMessage : Catalog<M[K]>
}

type Join<P extends string, K extends string> = P extends '' ? K : `${P}.${K}`

/** The dotted paths to every leaf: 'home.title' | 'items.count'. */
export type MessageKey<M, P extends string = ''> = {
  [K in keyof M & string]: M[K] extends string | { readonly other: string } ? Join<P, K> : MessageKey<M[K], Join<P, K>>
}[keyof M & string]

type PlaceholderNames<S extends string> = S extends `${string}{${infer N}}${infer Rest}` ? N | PlaceholderNames<Rest> : never

/** The params a source string needs: each `{name}` required; none (undefined) when it has no placeholder. */
export type Params<S> = S extends string
  ? [PlaceholderNames<S>] extends [never]
    ? undefined
    : { [N in PlaceholderNames<S>]: string | number }
  : S extends { readonly other: string }
    ? { count: number } & { [N in Exclude<PlaceholderNames<Extract<S[keyof S], string>>, 'count'>]: string | number }
    : undefined

type ValueAt<M, K extends string> = K extends `${infer Head}.${infer Tail}`
  ? Head extends keyof M
    ? ValueAt<M[Head], Tail>
    : never
  : K extends keyof M
    ? M[K]
    : never

type TranslateArgs<M, K extends string> =
  undefined extends Params<ValueAt<M, K>> ? [params?: Params<ValueAt<M, K>>] : [params: Params<ValueAt<M, K>>]

/** `t(key, params?)`: the key must exist in the source catalog, and params are required exactly when it needs them. */
export type Translator<M> = <K extends MessageKey<M>>(key: K, ...args: TranslateArgs<M, K>) => string

/**
 * Types a translation against the English source and rejects extra keys:
 * `export const fr = defineCatalog<typeof en>()({ … })`. A plain `const fr: Catalog<typeof en> = { … }`
 * does the same for object literals; this helper just names the intent and keeps the typed result.
 */
export function defineCatalog<M>(): (catalog: Catalog<M>) => Catalog<M> {
  return (catalog) => catalog
}

type Values = Record<string, string | number>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPlural(value: unknown): value is Record<string, unknown> & { other: string } {
  return isRecord(value) && typeof value.other === 'string'
}

/** The leaf at a dotted key, or undefined (also when the key points at a group). */
function leafAt(messages: unknown, key: string): string | Record<string, unknown> | undefined {
  let node: unknown = messages
  for (const part of key.split('.')) {
    if (!isRecord(node) || !Object.hasOwn(node, part)) return undefined
    node = node[part]
  }
  if (typeof node === 'string') return node || undefined
  if (isPlural(node) && node.other) return node
  return undefined
}

export type PluralCategory = (typeof PLURAL_CATEGORIES)[number]

/**
 * The plural rules a language uses. Haitian Creole has no CLDR plural data (Intl answers `other`
 * for every number, so a catalog's `one` was never used); it counts the French way here.
 */
const pluralLanguage = (locale: string) => (locale.toLowerCase().split(/[-_]/)[0] === 'ht' ? 'fr' : locale)

/**
 * CLDR's cardinal plural category of `count`, without `Intl`: for engines that lack
 * `Intl.PluralRules` (Hermes on Android, which Expo apps run on). Covers en, fr, es, ht (as fr),
 * pt (Brazil; pt-PT apart) and ar; other languages get the English rule. Gives the same answers as
 * `Intl.PluralRules` (default options: up to 3 decimals) for these languages (tested).
 */
export function cldrPluralCategory(locale: string, count: number): PluralCategory {
  if (!Number.isFinite(count)) return 'other'
  const n = Math.round(Math.abs(count) * 1000) / 1000
  const whole = Number.isInteger(n)
  const i = Math.trunc(n)
  const millions = whole && i !== 0 && i % 1_000_000 === 0
  const tag = pluralLanguage(locale).toLowerCase()
  switch (tag.split(/[-_]/)[0]) {
    case 'fr':
      return i === 0 || i === 1 ? 'one' : millions ? 'many' : 'other'
    case 'pt':
      if (tag === 'pt-pt' || tag === 'pt_pt') return whole && i === 1 ? 'one' : millions ? 'many' : 'other'
      return i === 0 || i === 1 ? 'one' : millions ? 'many' : 'other'
    case 'es':
      return n === 1 ? 'one' : millions ? 'many' : 'other'
    case 'ar': {
      if (!whole) return 'other'
      const h = i % 100
      if (i === 0) return 'zero'
      if (i === 1) return 'one'
      if (i === 2) return 'two'
      if (h >= 3 && h <= 10) return 'few'
      return h >= 11 ? 'many' : 'other'
    }
    default:
      return whole && i === 1 ? 'one' : 'other'
  }
}

/** `Intl.PluralRules` where the engine has it, else {@link cldrPluralCategory}. */
function pluralSelector(locale: string): (count: number) => PluralCategory {
  const language = pluralLanguage(locale)
  if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
    const rules = new Intl.PluralRules(language)
    return (count) => rules.select(count)
  }
  return (count) => cldrPluralCategory(language, count)
}

export function createTranslator<M extends Messages>(locale: Locale, messages: M, fallback?: M): Translator<M>
/**
 * A translation typed by its source: `createTranslator<typeof en>('fr', fr)` (a website sends only the
 * active language's catalog, so there may be no English fallback in the browser), or
 * `createTranslator('fr', fr, en)` with English as the fallback for missing or empty strings.
 */
export function createTranslator<M extends Messages>(locale: Locale, messages: Catalog<NoInfer<M>>, fallback?: M): Translator<M>
// The implementation returns `unknown` on purpose: the overloads above give callers the precise
// `Translator<M>`, and a plain `(key: string, params?) => string` can't be proven to match that generic type.
export function createTranslator(locale: Locale, messages: object, fallback?: object): unknown {
  const select = pluralSelector(locale)
  const numbers = typeof Intl !== 'undefined' && typeof Intl.NumberFormat === 'function' ? new Intl.NumberFormat(locale) : undefined
  const fill = (template: string, params: Values | undefined, formatNumbers: boolean) =>
    template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
      // Own keys only: `{constructor}` or `{toString}` in a message must never print a built-in.
      const value = params && Object.hasOwn(params, name) ? params[name] : undefined
      if (value === undefined) return placeholder
      return typeof value === 'number' && formatNumbers && numbers ? numbers.format(value) : String(value)
    })
  return (key: string, params?: Values): string => {
    const leaf = leafAt(messages, key) ?? leafAt(fallback, key)
    if (leaf === undefined) return key
    if (typeof leaf === 'string') return fill(leaf, params, false)
    const count = params?.count
    const category = typeof count === 'number' ? select(count) : 'other'
    const chosen = leaf[category]
    return fill(typeof chosen === 'string' && chosen ? chosen : leaf.other === undefined ? key : String(leaf.other), params, true)
  }
}

// ---------------------------------------------------------------------------------------------
// Checking a translation (for tests)

const placeholdersOf = (text: string) => new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? ''))
const list = (names: Set<string>) =>
  names.size === 0
    ? 'none'
    : [...names]
        .sort()
        .map((name) => `{${name}}`)
        .join(', ')
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((name) => b.has(name))

function describe(value: unknown): string {
  if (typeof value === 'string') return 'a string'
  if (isPlural(value)) return 'a plural object'
  if (isRecord(value)) return 'a group of messages'
  return typeof value
}

function compare(source: unknown, translation: unknown, path: string, problems: string[]): void {
  const sourceIsGroup = isRecord(source) && !isPlural(source)
  if (sourceIsGroup) {
    if (!isRecord(translation) || isPlural(translation)) {
      problems.push(`${path}: expected a group of messages, found ${describe(translation)}`)
      return
    }
    for (const key of Object.keys(source)) {
      const child = path ? `${path}.${key}` : key
      if (!(key in translation)) problems.push(`${child}: missing key`)
      else compare(source[key], translation[key], child, problems)
    }
    for (const key of Object.keys(translation)) if (!(key in source)) problems.push(`${path ? `${path}.${key}` : key}: extra key`)
    return
  }
  if (typeof source === 'string') {
    if (typeof translation !== 'string') return void problems.push(`${path}: expected a string, found ${describe(translation)}`)
    if (translation.trim() === '') return void problems.push(`${path}: empty string`)
    const wanted = placeholdersOf(source)
    const found = placeholdersOf(translation)
    if (!sameSet(wanted, found)) problems.push(`${path}: placeholders differ (source ${list(wanted)}, translation ${list(found)})`)
    return
  }
  if (isPlural(source)) {
    if (!isRecord(translation) || typeof translation.other !== 'string') {
      problems.push(`${path}: plural object must have an "other" string, found ${describe(translation)}`)
      return
    }
    // Every category may use `count` and must keep the source's other placeholders.
    const required = placeholdersOf(source.other)
    required.delete('count')
    const allowed = new Set([...required, 'count'])
    for (const [category, text] of Object.entries(translation)) {
      const at = `${path}.${category}`
      if (!PLURAL_CATEGORIES.some((name) => name === category)) problems.push(`${at}: unknown plural category`)
      else if (typeof text !== 'string' || text.trim() === '') problems.push(`${at}: empty string`)
      else {
        const found = placeholdersOf(text)
        const missing = [...required].filter((name) => !found.has(name))
        const unknown = [...found].filter((name) => !allowed.has(name))
        if (missing.length || unknown.length)
          problems.push(`${at}: placeholders differ (source allows ${list(allowed)}, translation has ${list(found)})`)
      }
    }
    return
  }
}

/**
 * Problems in a translation, as readable strings naming the dotted key: missing keys, extra keys,
 * empty strings, plural objects without `other`, and placeholder sets that differ from the source's
 * (for plurals, per category: the source `other`'s placeholders, plus `count`). Empty list means fine.
 */
export function checkCatalog(source: object, translation: object): string[] {
  const problems: string[] = []
  compare(source, translation, '', problems)
  return problems
}
