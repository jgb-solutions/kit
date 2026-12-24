import { describe, expect, test } from 'bun:test'
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { fetchProductsFeed } from '../products'
import { type ProductsError, type ProductsFeed, readProductsFeed } from './effect'

const product = { id: 'one', name: 'One', tagline: 'A product', url: 'https://one.example.com/', kind: 'web-app', category: 'Tools' }
const PLAY = 'https://play.google.com/store/apps/details?id=com.example.one'
const app = { id: 'one', product: 'one', name: 'One', tagline: 'An app', stores: [{ store: 'googlePlay', url: PLAY }] }
const GOOD = JSON.stringify({ version: 1, products: [product], apps: [app] })

/** A `fetch` that gives these answers in turn, the last one again and again, and counts the requests. */
function answers(...list: (() => Response | Promise<Response>)[]) {
  const seen: { url: string; init: RequestInit | undefined }[] = []
  const answer = async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(input), init })
    const next = list[Math.min(seen.length, list.length) - 1]
    if (!next) throw new Error('no answer left')
    return next()
  }
  return { fetch: Object.assign(answer, { preconnect: () => {} }), seen }
}
const good = () => new Response(GOOD)
const status = (code: number) => () => new Response('', { status: code })
const broken = () => Promise.reject(new TypeError('network down'))

/** Runs with a clock the test moves: a minute goes by at once, so every wait and time limit is over. */
const run = (effect: Effect.Effect<ProductsFeed, ProductsError>, after = '1 minute' as const) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Effect.result(effect), { startImmediately: true })
      // The answers come by promise: give them their turn between the steps of the clock.
      for (let step = 0; step < 5; step++) {
        yield* Effect.promise(() => Bun.sleep(1))
        yield* TestClock.adjust(after)
      }
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )
const failure = async (effect: Effect.Effect<ProductsFeed, ProductsError>): Promise<ProductsError> => {
  const result = await run(effect)
  if (result._tag !== 'Failure') throw new Error('it succeeded')
  return result.failure
}

describe('readProductsFeed', () => {
  test('gives what kit/products gives, from one request, following no redirect', async () => {
    const { fetch, seen } = answers(good)
    const feed = await Effect.runPromise(readProductsFeed({ fetch }))
    expect(feed).toEqual(await fetchProductsFeed({ fetch: answers(good).fetch }))
    expect(feed.apps.map(({ id }) => id)).toEqual(['one'])
    expect(seen).toHaveLength(1)
    expect(seen[0]?.url).toBe('https://jgb.solutions/products.json')
    expect(seen[0]?.init?.redirect).toBe('manual')
  })

  test.each([
    ['the network', broken],
    ['a 500', status(500)],
    ['a 503', status(503)],
    ['a 429', status(429)],
  ])('tries again after %s', async (_, bad) => {
    const { fetch, seen } = answers(bad, bad, good)
    expect((await run(readProductsFeed({ fetch })))._tag).toBe('Success')
    expect(seen).toHaveLength(3)
  })

  test('waits before it tries again', async () => {
    const { fetch, seen } = answers(broken, good)
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(readProductsFeed({ fetch }), { startImmediately: true })
        yield* Effect.promise(() => Bun.sleep(5))
        yield* TestClock.adjust('200 millis')
        yield* Effect.promise(() => Bun.sleep(5))
        expect(seen).toHaveLength(1)
        yield* TestClock.adjust('1 second')
        yield* Fiber.join(fiber)
        expect(seen).toHaveLength(2)
      }).pipe(Effect.provide(TestClock.layer())),
    )
  })

  test('stops after two more tries, or as many as asked', async () => {
    const down = answers(status(502))
    expect(await failure(readProductsFeed({ fetch: down.fetch }))).toMatchObject({ _tag: 'ProductsRefused', status: 502 })
    expect(down.seen).toHaveLength(3)
    const once = answers(broken)
    const error = await failure(readProductsFeed({ fetch: once.fetch, retries: 0 }))
    expect(error).toMatchObject({ _tag: 'ProductsUnreachable', message: 'products feed: network down' })
    expect(once.seen).toHaveLength(1)
  })

  test.each([
    ['a redirect', status(302), 'ProductsRefused', /HTTP 302/],
    ['a redirect in a browser', () => Response.error(), 'ProductsRefused', /HTTP 0/],
    ['a 404', status(404), 'ProductsRefused', /HTTP 404/],
    ['another version', () => new Response('{"version":2}'), 'ProductsInvalid', /version: 1/],
    ['text that is not JSON', () => new Response('<html>'), 'ProductsInvalid', /not JSON/],
    ['a huge body', () => new Response('x'.repeat(300 * 1024)), 'ProductsInvalid', /too large/],
    ['a huge length', () => new Response(GOOD, { headers: { 'content-length': '300000' } }), 'ProductsInvalid', /too large/],
  ] as const)('refuses %s at once, without another try', async (_, bad, tag, message) => {
    const { fetch, seen } = answers(bad)
    const error = await failure(readProductsFeed({ fetch }))
    expect(error._tag).toBe(tag)
    expect(error.message).toMatch(message)
    expect(seen).toHaveLength(1)
  })

  test('refuses an address that is not https before asking', async () => {
    const { fetch, seen } = answers(good)
    expect((await failure(readProductsFeed({ fetch, url: 'http://jgb.solutions/products.json' })))._tag).toBe('ProductsInvalid')
    expect(seen).toHaveLength(0)
  })

  /** An answer whose body never ends, as from a server that hangs. */
  const hanging = () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{')) }))
  test('gives up on an answer that never ends, and stops its request', async () => {
    const { fetch, seen } = answers(hanging)
    expect((await failure(readProductsFeed({ fetch, retries: 0 })))._tag).toBe('ProductsTimeout')
    expect(seen[0]?.init?.signal?.aborted).toBe(true)
  })

  test('a caller that stops waiting stops the request, and no other follows', async () => {
    const { fetch, seen } = answers(hanging)
    const stop = new AbortController()
    const waiting = Effect.runPromise(readProductsFeed({ fetch }), { signal: stop.signal })
    await Bun.sleep(5)
    stop.abort()
    expect(waiting).rejects.toThrow()
    await Bun.sleep(5)
    expect(seen).toHaveLength(1)
    expect(seen[0]?.init?.signal?.aborted).toBe(true)
  })
})
