import { Effect } from 'effect'
import { download, type Downloaded, type Fetch, messageOf } from './download'
import { readProductsFeed } from './effect'
import type { JgbCategoryNames, JgbProduct, JgbStoreApp } from './feed'
import { TIMEOUT_MS } from './limits'

/** The part of Bun's global this module uses (as in auth/bun.ts): build scripts run on Bun. */
declare const Bun: {
  file(path: string): { exists(): Promise<boolean> }
  write(path: string, bytes: Uint8Array): Promise<number>
}

/** The feed takes an icon from any https site. Copied into an app's own files, only ours. */
const ICONS_FROM = 'https://jgb.solutions/'
/** Ours are a few kilobytes; a larger one is a mistake. */
const MAX_ICON_BYTES = 200 * 1024
const ICON_TYPES: Readonly<Record<string, string>> = { svg: 'image/svg+xml', png: 'image/png' }

/** `iconFile`: the icon's name in the folder (`musivo.svg`), or null when there is none to show. */
type Copied<T> = T & { iconFile: string | null }
export type CopiedProducts = { products: Copied<JgbProduct>[]; apps: Copied<JgbStoreApp>[]; categories: JgbCategoryNames }

export type CopyProductsOptions = {
  /** The folder the icons go in, such as `public/jgb-products`. */
  icons: string
  /** Saves the list. Called once the icons are in, and never with an empty list. */
  save: (list: CopiedProducts) => unknown
  /** Changes an icon before it is saved, such as a smaller PNG, or saves more sizes beside it. */
  icon?: (bytes: Uint8Array<ArrayBuffer>, file: string) => Uint8Array | Promise<Uint8Array>
  /** Defaults to the global `fetch`. */
  fetch?: Fetch
}

const nameOf = (url: string) => /^https:\/\/[^\s"'<>?#]+\.(svg|png)$/.exec(url)?.[1]

/**
 * For a build script: our products, apps and their icons, into the app's own files. It never fails: when the feed can't be read, or
 * `save` fails, the copy from last time stays, and a warning says why. The same goes for each icon. Gives whether the list was saved.
 */
export const copyProducts = Effect.fnUntraced(function* (options: CopyProductsOptions): Effect.fn.Return<boolean> {
  const { fetch: fetchImpl = fetch, icon: change = (bytes) => bytes } = options
  const folder = options.icons.replace(/\/+$/, '')
  const warn = (message: string) => Effect.sync(() => console.warn(`JGB products: ${message}`))

  const saveIcon = Effect.fnUntraced(function* (url: string, file: string, type: string) {
    const what = `${file} not copied`
    const got: Downloaded = yield* download(url, {
      what,
      accept: type,
      maxBytes: MAX_ICON_BYTES,
      timeout: TIMEOUT_MS,
      retries: 2,
      fetch: fetchImpl,
    })
    if (got.bytes.length === 0 || !got.type.startsWith(type)) return yield* warn(`${what}: not an image`)
    yield* Effect.tryPromise({
      try: async () => Bun.write(`${folder}/${file}`, await change(got.bytes, file)),
      catch: (error) => ({ message: `${what}: ${messageOf(error)}` }),
    })
  })
  /** The icon's file, new or from last time, or null. */
  const copyIcon = Effect.fnUntraced(function* (url: string, name: string): Effect.fn.Return<string | null> {
    const kind = nameOf(url)
    const type = ICON_TYPES[kind ?? '']
    if (!type || !url.startsWith(ICONS_FROM)) {
      yield* warn(`${name} has no icon of ours`)
      return null
    }
    const file = `${name}.${kind}`
    yield* saveIcon(url, file, type).pipe(Effect.catch(({ message }) => warn(message)))
    return (yield* Effect.promise(() => Bun.file(`${folder}/${file}`).exists())) ? file : null
  })

  const copy = Effect.gen(function* () {
    const { products, apps, categories } = yield* readProductsFeed({ fetch: fetchImpl })
    /** Each address once: an app mostly has its website's icon. */
    const names = new Map<string, string>()
    for (const { icon, id } of products) if (icon && !names.has(icon)) names.set(icon, id)
    for (const { icon, id } of apps) if (icon && !names.has(icon)) names.set(icon, `app-${id}`)
    const copied = yield* Effect.forEach(names, ([url, name]) => Effect.map(copyIcon(url, name), (file) => [url, file] as const), {
      concurrency: 4,
    })
    const files = new Map(copied)
    const withFile = <T extends { icon: string | null }>(item: T): Copied<T> => ({ ...item, iconFile: files.get(item.icon ?? '') ?? null })
    const list = { products: products.map(withFile), apps: apps.map(withFile), categories }
    yield* Effect.tryPromise({ try: async () => options.save(list), catch: (error) => ({ message: messageOf(error) }) })
    yield* Effect.sync(() => console.log(`JGB products: ${products.length} sites and ${apps.length} apps`))
    return true
  })
  return yield* copy.pipe(Effect.catch(({ message }) => Effect.as(warn(`kept the saved list (${message})`), false)))
})
