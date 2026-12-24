/** One download, for the feed and its icons: with a time limit, a size limit and more tries, all with the same typed errors. */
import { Data, type Duration, Effect, Schedule } from 'effect'
import type { Fetch } from './feed'

/** No answer: the network failed, or the answer broke off. */
export class ProductsUnreachable extends Data.TaggedError('ProductsUnreachable')<{ readonly message: string; readonly cause: unknown }> {}
/** No answer in time. */
export class ProductsTimeout extends Data.TaggedError('ProductsTimeout')<{ readonly message: string }> {}
/** An answer other than 200. A redirect counts too (3xx, or 0 in a browser): it is never followed. */
export class ProductsRefused extends Data.TaggedError('ProductsRefused')<{ readonly message: string; readonly status: number }> {}
/** An address that isn't https, or an answer that isn't a products feed. */
export class ProductsInvalid extends Data.TaggedError('ProductsInvalid')<{ readonly message: string }> {}

export type ProductsError = ProductsUnreachable | ProductsTimeout | ProductsRefused | ProductsInvalid

type Download = {
  /** What it is, for the messages: "products feed". */
  what: string
  accept: string
  maxBytes: number
  timeout: Duration.Input
  retries: number
  fetch: Fetch
}
export type Downloaded = { type: string; bytes: Uint8Array<ArrayBuffer> }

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

export function messageOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message
  try {
    return String(error)
  } catch {
    return 'an error without words'
  }
}
/** The body, or null once it is over the limit: no more than that is ever kept in memory. */
async function readBody(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      reader.cancel().catch(() => {})
      return null
    }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.byteLength
  }
  return all
}

/** One request, its answer's body read too: a cancelled Effect stops both. No body for a status other than 200, or one that is too large. */
async function request(url: string, { fetch, accept, maxBytes }: Download, signal: AbortSignal) {
  // 'manual', never 'error': fetchFeed in feed.ts says why.
  const response = await fetch(url, { headers: { accept }, redirect: 'manual', signal })
  const { status, body } = response
  const type = response.headers.get('content-type') ?? ''
  if (status !== 200 || Number(response.headers.get('content-length') ?? 0) > maxBytes) {
    // Not waited for: a body that can't be let go must not hide the answer.
    body?.cancel().catch(() => {})
    return { status, type, bytes: null }
  }
  return { status, type, bytes: body ? await readBody(body, maxBytes) : new Uint8Array() }
}

const once = Effect.fnUntraced(function* (url: string, options: Download): Effect.fn.Return<Downloaded, ProductsError> {
  const { what } = options
  const { status, type, bytes } = yield* Effect.tryPromise({
    try: (signal) => request(url, options, signal),
    catch: (cause) => new ProductsUnreachable({ message: `${what}: ${messageOf(cause)}`, cause }),
  })
  if (status !== 200) return yield* new ProductsRefused({ message: `${what}: HTTP ${status}`, status })
  if (bytes === null) return yield* new ProductsInvalid({ message: `${what}: too large` })
  return { type, bytes }
})

/** No answer, a slow one, a 429 or a 5xx is tried again, after about 0.3 and 0.6 seconds. */
export const download = (url: string, options: Download): Effect.Effect<Downloaded, ProductsError> =>
  once(url, options).pipe(
    Effect.timeoutOrElse({
      duration: options.timeout,
      orElse: () => Effect.fail(new ProductsTimeout({ message: `${options.what}: no answer in time` })),
    }),
    Effect.retry({ schedule: Schedule.exponential('300 millis').pipe(Schedule.jittered), times: options.retries, while: mayPass }),
  )
