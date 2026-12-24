/**
 * kit/products/effect: the products feed for an app or a build script written with Effect. For servers only: a page or a phone
 * uses kit/products, which needs no Effect. The feed is checked by kit/products' own functions, so both give the same list.
 */
import { Data, type Duration, Effect, Schedule } from 'effect'
import { type JgbProduct, type JgbStoreApp, parseApps, parseProductsFeed, PRODUCTS_FEED_URL, safeHttpsUrl } from './feed'
import { MAX_BYTES, TIMEOUT_MS } from './limits'

/** No answer: the network failed, or the answer broke off. */
export class ProductsUnreachable extends Data.TaggedError('ProductsUnreachable')<{ readonly message: string; readonly cause: unknown }> {}
/** No answer in time. */
export class ProductsTimeout extends Data.TaggedError('ProductsTimeout')<{ readonly message: string }> {}
/** An answer other than 200. A redirect counts too (3xx, or 0 in a browser): it is never followed. */
export class ProductsRefused extends Data.TaggedError('ProductsRefused')<{ readonly message: string; readonly status: number }> {}
/** An address that isn't https, or an answer that isn't a products feed. */
export class ProductsInvalid extends Data.TaggedError('ProductsInvalid')<{ readonly message: string }> {}

export type ProductsError = ProductsUnreachable | ProductsTimeout | ProductsRefused | ProductsInvalid

export type ProductsFeed = { products: JgbProduct[]; apps: JgbStoreApp[] }

export type ProductsFeedOptions = {
  /** Defaults to PRODUCTS_FEED_URL. */
  url?: string
  /** For each try. Defaults to 8 seconds. */
  timeout?: Duration.Input
  /** How many more tries after one that may go better the next time. Defaults to 2; 0 for none. */
  retries?: number
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch
}

/** Only what may go better the next time: a wrong feed or a 404 is the same a second later. */
const mayPass = (error: ProductsError): boolean => {
  switch (error._tag) {
    case 'ProductsUnreachable':
    case 'ProductsTimeout':
      return true
    case 'ProductsRefused':
      return error.status === 429 || error.status >= 500
    case 'ProductsInvalid':
      return false
  }
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const invalid = (message: string) => new ProductsInvalid({ message })

/** The body as text, or null once it is over the limit: no more than that is ever kept in memory. */
async function readBody(body: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > MAX_BYTES) {
      reader.cancel().catch(() => {})
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** One request, its answer's body read too: a cancelled Effect stops both. No body for a status other than 200, or one that is too large. */
async function request(url: string, fetchImpl: typeof fetch, signal: AbortSignal): Promise<{ status: number; body: string | null }> {
  // 'manual', never 'error': fetchFeed in feed.ts says why.
  const response = await fetchImpl(url, { headers: { accept: 'application/json' }, redirect: 'manual', signal })
  const { status, body } = response
  if (status !== 200 || Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) {
    // Not waited for: a body that can't be let go must not hide the answer.
    body?.cancel().catch(() => {})
    return { status, body: null }
  }
  return { status, body: body ? await readBody(body) : '' }
}

const readOnce = Effect.fnUntraced(function* (url: string, fetchImpl: typeof fetch): Effect.fn.Return<ProductsFeed, ProductsError> {
  const { status, body } = yield* Effect.tryPromise({
    try: (signal) => request(url, fetchImpl, signal),
    catch: (cause) => new ProductsUnreachable({ message: `products feed: ${messageOf(cause)}`, cause }),
  })
  if (status !== 200) return yield* new ProductsRefused({ message: `products feed: HTTP ${status}`, status })
  if (body === null) return yield* invalid('products feed: too large')
  return yield* Effect.try({
    try: () => {
      const feed: unknown = JSON.parse(body)
      return { products: parseProductsFeed(feed), apps: parseApps(feed) }
    },
    catch: (error) => invalid(error instanceof SyntaxError ? 'products feed: not JSON' : messageOf(error)),
  })
})

/**
 * Reads the live feed: the websites (`products`) and the apps live in a store (`apps`). No answer, a slow one, a 429 or a 5xx is
 * tried again, after about 0.3 and 0.6 seconds. It keeps no copy: a caller keeps its own for the day the feed can't be read.
 */
export const readProductsFeed = Effect.fnUntraced(function* (
  options: ProductsFeedOptions = {},
): Effect.fn.Return<ProductsFeed, ProductsError> {
  const { url = PRODUCTS_FEED_URL, timeout = TIMEOUT_MS, retries = 2, fetch: fetchImpl = fetch } = options
  if (!safeHttpsUrl(url)) return yield* invalid('products feed: the feed URL must be https')
  return yield* readOnce(url, fetchImpl).pipe(
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(new ProductsTimeout({ message: 'products feed: no answer in time' })),
    }),
    Effect.retry({ schedule: Schedule.exponential('300 millis').pipe(Schedule.jittered), times: retries, while: mayPass }),
  )
})
