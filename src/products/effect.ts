/**
 * kit/products/effect: the products feed for an app or a build script written with Effect. For servers only: a page or a phone
 * uses kit/products, which needs no Effect. The feed is checked by kit/products' own functions, so both give the same list.
 */
import { type Duration, Effect } from 'effect'
import { download, type Fetch, messageOf, type ProductsError, ProductsInvalid } from './download'
import { type ProductsFeed, parseApps, parseCategoryNames, parseProductsFeed, PRODUCTS_FEED_URL, safeHttpsUrl } from './feed'
import { MAX_BYTES, TIMEOUT_MS } from './limits'

export type { ProductsFeed } from './feed'
export { type Fetch, type ProductsError, ProductsInvalid, ProductsRefused, ProductsTimeout, ProductsUnreachable } from './download'
export { type CopiedProducts, copyProducts, type CopyProductsOptions } from './copy'

export type ProductsFeedOptions = {
  /** Defaults to PRODUCTS_FEED_URL. */
  url?: string
  /** For each try. Defaults to 8 seconds. */
  timeout?: Duration.Input
  /** How many more tries after one that may go better the next time. Defaults to 2; 0 for none. */
  retries?: number
  /** Defaults to the global `fetch`. */
  fetch?: Fetch
}

const invalid = (message: string) => new ProductsInvalid({ message })

/**
 * Reads the live feed: the websites (`products`), the apps live in a store (`apps`) and the categories' names in other languages
 * (`categories`). No answer, a slow one, a 429 or a 5xx is tried again, after about 0.3 and 0.6 seconds. A feed without a single
 * product is refused: it would empty a footer. It keeps no copy: {@link copyProducts} does.
 */
export const readProductsFeed = Effect.fnUntraced(function* (
  options: ProductsFeedOptions = {},
): Effect.fn.Return<ProductsFeed, ProductsError> {
  const { url = PRODUCTS_FEED_URL, timeout = TIMEOUT_MS, retries = 2, fetch: fetchImpl = fetch } = options
  if (!safeHttpsUrl(url)) return yield* invalid('products feed: the feed URL must be https')
  const { bytes } = yield* download(url, {
    what: 'products feed',
    accept: 'application/json',
    maxBytes: MAX_BYTES,
    timeout,
    retries,
    fetch: fetchImpl,
  })
  const feed = yield* Effect.try({
    try: () => {
      const json: unknown = JSON.parse(new TextDecoder().decode(bytes))
      return { products: parseProductsFeed(json), apps: parseApps(json), categories: parseCategoryNames(json) }
    },
    catch: (error) => invalid(error instanceof SyntaxError ? 'products feed: not JSON' : messageOf(error)),
  })
  if (feed.products.length === 0) return yield* invalid('products feed: no products')
  return feed
})
