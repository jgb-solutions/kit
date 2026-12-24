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
    expect(new Headers(seen[0]?.init?.headers).get('accept')).toBe('application/json')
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

  test('waits longer before the last try', async () => {
    const { fetch, seen } = answers(broken)
    const turn = Effect.promise(() => Bun.sleep(5))
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(Effect.flip(readProductsFeed({ fetch })), { startImmediately: true })
        yield* turn
        // 300 ms, 20% more at most.
        yield* TestClock.adjust('361 millis')
        yield* turn
        expect(seen).toHaveLength(2)
        // 600 ms, 20% less at most, counted from the second try, which came 1 to 121 ms before now.
        yield* TestClock.adjust('350 millis')
        yield* turn
        expect(seen).toHaveLength(2)
        yield* TestClock.adjust('400 millis')
        yield* Fiber.join(fiber)
        expect(seen).toHaveLength(3)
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
    ['a feed without products', () => new Response('{"version":1,"products":[]}'), 'ProductsInvalid', /no products/],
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

  test('keeps to the time it is given', async () => {
    const { fetch, seen } = answers(hanging)
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(Effect.flip(readProductsFeed({ fetch, retries: 0, timeout: '1 second' })), {
          startImmediately: true,
        })
        yield* Effect.promise(() => Bun.sleep(5))
        yield* TestClock.adjust('900 millis')
        expect(seen[0]?.init?.signal?.aborted).toBe(false)
        yield* TestClock.adjust('200 millis')
        expect((yield* Fiber.join(fiber))._tag).toBe('ProductsTimeout')
      }).pipe(Effect.provide(TestClock.layer())),
    )
  })

  test.each([
    ['lets go of the body', () => {}],
    ['a body that fails as it is let go', () => Promise.reject(new Error('cancel failed'))],
    ['a body that never lets go', () => new Promise<void>(() => {})],
  ])('a refused answer: %s', async (_, cancel) => {
    for (const init of [{ status: 404 }, { status: 302 }, { headers: { 'content-length': '900000' } }]) {
      let cancelled = 0
      const body = () =>
        new ReadableStream({
          cancel() {
            cancelled++
            return cancel()
          },
        })
      const { fetch, seen } = answers(() => new Response(body(), init))
      expect((await failure(readProductsFeed({ fetch })))._tag).toBe('status' in init ? 'ProductsRefused' : 'ProductsInvalid')
      expect(seen).toHaveLength(1)
      expect(cancelled).toBe(1)
    }
  })

  test('stops reading a body with no end once it is over the limit', async () => {
    let sent = 0
    const endless = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            sent += 64 * 1024
            controller.enqueue(new Uint8Array(64 * 1024).fill(32))
          },
        }),
      )
    expect((await failure(readProductsFeed({ fetch: answers(endless).fetch }))).message).toMatch(/too large/)
    expect(sent).toBeLessThan(1024 * 1024)
  })

  test('reads letters cut in two between two parts of the answer', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ version: 1, products: [{ ...product, name: 'Çà et là' }] }))
    const parts = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const byte of bytes) controller.enqueue(new Uint8Array([byte]))
            controller.close()
          },
        }),
      )
    const feed = await Effect.runPromise(readProductsFeed({ fetch: answers(parts).fetch }))
    expect(feed.products[0]?.name).toBe('Çà et là')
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
