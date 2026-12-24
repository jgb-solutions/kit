import { Cause, Effect } from 'effect'
import { download, messageOf } from './download'
import { readProductsFeed } from './effect'
import type { Fetch, JgbCategoryNames, JgbProduct, JgbStoreApp } from './feed'
import { TIMEOUT_MS } from './limits'

/** The parts of Bun's globals this module uses (as in auth/bun.ts): build scripts run on Bun. */
declare const Bun: {
  file(path: string): { size: number }
  write(path: string, content: Uint8Array | string): Promise<number>
}
declare const process: {
  getBuiltinModule(name: 'node:fs/promises'): {
    rename(from: string, to: string): Promise<void>
    rm(path: string, options: { force: boolean }): Promise<void>
  }
}

/** The feed takes an icon from any https site. Copied into an app's own files, only ours. */
const ICONS_FROM = 'https://jgb.solutions/'
/** Ours are a few kilobytes; a larger one is a mistake. */
const MAX_ICON_BYTES = 200 * 1024
const ICON_TYPES = { svg: 'image/svg+xml', png: 'image/png' } as const
type Kind = keyof typeof ICON_TYPES

/** `iconFile`: the icon's name in the folder (`musivo.svg`), or null when there is none to show. */
type Copied<T> = T & { iconFile: string | null }
/** In the feed's own shape, so `parseProductsFeed`, `parseApps` and `parseCategoryNames` can read a saved copy. */
export type CopiedProducts = {
  version: 1
  products: Copied<JgbProduct>[]
  apps: Copied<JgbStoreApp>[]
  categories: JgbCategoryNames
}

export type CopyProductsOptions = {
  /** The folder the icons go in, such as `public/jgb-products`. */
  icons: string
  /**
   * The JSON files to write, by their path: `(list) => ({ 'src/jgb-products.json': list })`, with only what the app shows. To keep
   * the files from last time, such as when nothing would be left to show, throw.
   */
  files: (list: CopiedProducts) => Readonly<Record<string, unknown>>
  /** Changes an icon before it is saved, such as a smaller PNG, or saves more sizes beside it. */
  icon?: (bytes: Uint8Array<ArrayBuffer>, file: string) => Uint8Array | Promise<Uint8Array>
  /** Defaults to the global `fetch`. */
  fetch?: Fetch
}

/** Files that take the old ones' place only once all of them are written: a full disk or a stopped build never leaves half a file. */
const writeWhole = Effect.fnUntraced(function* (files: readonly (readonly [path: string, content: Uint8Array | string])[]) {
  const { rename, rm } = process.getBuiltinModule('node:fs/promises')
  const attempt = <A>(action: () => Promise<A>) => Effect.tryPromise({ try: action, catch: (error) => ({ message: messageOf(error) }) })
  // A name of its own for each run: two builds at once don't write in each other's files
  const run = crypto.randomUUID()
  const fresh = (path: string) => `${path}.${run}.new`
  const write = Effect.gen(function* () {
    for (const [path, content] of files) yield* attempt(() => Bun.write(fresh(path), content))
    for (const [path] of files) yield* attempt(() => rename(fresh(path), path))
  })
  const clean = Effect.forEach(files, ([path]) => Effect.ignore(attempt(() => rm(fresh(path), { force: true }))), { discard: true })
  yield* Effect.ensuring(write, clean)
})

const kindOf = (url: string): Kind | null => {
  const kind = /^https:\/\/[^\s"'<>?#]+\.(svg|png)$/.exec(url)?.[1]
  return url.startsWith(ICONS_FROM) && (kind === 'svg' || kind === 'png') ? kind : null
}

/** Only declarations and comments may come before `<svg`. */
const SVG_START = /^(?:\s|<\?[^>]*>|<!--(?:(?!-->)[\s\S])*-->|<!DOCTYPE[^>[]*>)*<svg[\s/>]/i
/** Scripts, pages inside the picture, moving parts, and the ways to write them so that they don't look like it. */
const MORE_THAN_DRAWING =
  /<script|<foreignObject|<iframe|<set\b|<animate|<[^\s<>/:]+:|[\s/"']on\w+\s*=|javascript:|&#|<!ENTITY|<!ATTLIST|<\?xml-stylesheet/i

/**
 * What is wrong with these bytes as an icon, or null. An SVG is a page of its own when somebody opens it, so one that isn't a plain
 * picture is refused. No list like this one is complete: it comes on top of taking icons from our own site only.
 */
function wrongWith(bytes: Uint8Array, kind: Kind): string | null {
  if (kind === 'png') return [0x89, 0x50, 0x4e, 0x47].every((byte, at) => bytes[at] === byte) ? null : 'not a PNG'
  const text = new TextDecoder().decode(bytes)
  if (!SVG_START.test(text)) return 'not an SVG'
  return MORE_THAN_DRAWING.test(text) ? 'an SVG that does more than draw' : null
}

function jsonOf(path: string, value: unknown): string {
  const json: string | undefined = JSON.stringify(value, null, 2)
  if (json === undefined) throw new Error(`nothing to write in ${path}`)
  return `${json}\n`
}

/** A message for the log on one line: what a feed says can't write lines of its own there. */
const oneLine = (message: string) => message.replace(/\p{Cc}+/gu, ' ').slice(0, 300)

/**
 * For a build script: our products, apps and their icons, into the app's own files. It never fails: when the feed can't be read or a
 * file can't be written, the ones from last time stay, and a warning says why. The same goes for each icon. Gives whether the files
 * are new.
 */
export const copyProducts = Effect.fnUntraced(function* (options: CopyProductsOptions): Effect.fn.Return<boolean> {
  const { fetch: fetchImpl = fetch, icon: change = (bytes) => bytes } = options
  const folder = options.icons.replace(/\/+$/, '')
  const warn = (message: string) => Effect.sync(() => console.warn(oneLine(`JGB products: ${message}`)))
  /** A name's icon in the folder, new or from last time. */
  const saved = (name: string) => [`${name}.svg`, `${name}.png`].filter((file) => Bun.file(`${folder}/${file}`).size > 0)

  const saveIcon = Effect.fnUntraced(function* (url: string, file: string, kind: Kind) {
    const refuse = (message: string) => Effect.fail({ message: `${file} not copied: ${message}` })
    const { type, bytes } = yield* download(url, {
      what: `${file} not copied`,
      accept: ICON_TYPES[kind],
      maxBytes: MAX_ICON_BYTES,
      timeout: TIMEOUT_MS,
      retries: 1,
      fetch: fetchImpl,
    })
    if (type.split(';')[0]?.trim().toLowerCase() !== ICON_TYPES[kind]) return yield* refuse(`it is ${type || 'of no type'}`)
    const wrong = wrongWith(bytes, kind)
    if (wrong) return yield* refuse(wrong)
    const changed = yield* Effect.tryPromise({
      try: async () => change(bytes, file),
      catch: (error) => ({ message: `${file} not copied: ${messageOf(error)}` }),
    }).pipe(Effect.timeoutOrElse({ duration: '30 seconds', orElse: () => refuse('changing it took too long') }))
    if (!(changed instanceof Uint8Array) || changed.length === 0) return yield* refuse('nothing left of it')
    yield* writeWhole([[`${folder}/${file}`, changed]]).pipe(Effect.catch(({ message }) => refuse(message)))
  })
  /** The icon's file, new or from last time, or null. */
  const copyIcon = Effect.fnUntraced(function* (url: string, name: string): Effect.fn.Return<string | null> {
    const kind = kindOf(url)
    if (!kind) {
      yield* warn(`${name} has no icon of ours`)
      return null
    }
    const file = `${name}.${kind}`
    const copied = yield* saveIcon(url, file, kind).pipe(
      Effect.as(true),
      Effect.catch(({ message }) => Effect.as(warn(message), false)),
    )
    if (copied) return file
    const old = saved(name)
    return old.find((each) => each === file) ?? old[0] ?? null
  })

  const copy = Effect.gen(function* () {
    const { products, apps, categories } = yield* readProductsFeed({ fetch: fetchImpl })
    /** Each address once: an app mostly has its website's icon. No product's id has a dot. */
    const names = new Map<string, string>()
    for (const { icon, id } of products) if (icon && !names.has(icon)) names.set(icon, id)
    for (const { icon, id } of apps) if (icon && !names.has(icon)) names.set(icon, `app.${id}`)
    const copied = yield* Effect.forEach(names, ([url, name]) => Effect.map(copyIcon(url, name), (file) => [url, file] as const), {
      concurrency: 8,
    })
    const files = new Map(copied)
    const fileOf = (icon: string | null) => (icon && files.get(icon)) || null
    const sites = products.map((product) => ({ ...product, iconFile: fileOf(product.icon) }))
    /** An app without an icon of its own shows its website's. */
    const siteIcon = new Map(sites.map(({ id, iconFile }) => [id, iconFile]))
    const list: CopiedProducts = {
      version: 1,
      products: sites,
      apps: apps.map((app) => ({ ...app, iconFile: fileOf(app.icon) ?? siteIcon.get(app.product) ?? null })),
      categories,
    }
    const written = Object.entries(options.files(list)).map(([path, value]) => [path, jsonOf(path, value)] as const)
    if (written.length === 0) return yield* Effect.fail({ message: 'no files to write' })
    yield* writeWhole(written)
    yield* Effect.sync(() => console.log(`JGB products: ${products.length} sites and ${apps.length} apps`))
    return true
  })
  // Also what an app's own functions throw
  return yield* copy.pipe(Effect.catchCause((cause) => Effect.as(warn(`kept the saved list (${messageOf(Cause.squash(cause))})`), false)))
})
