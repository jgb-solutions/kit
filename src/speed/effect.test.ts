import { describe, expect, test } from 'bun:test'
import { Effect, Fiber, Redacted } from 'effect'
import { TestClock } from 'effect/testing'
import { createSpeedClient } from './client'
import { makeSpeed, type SpeedProblem } from './client/effect'
import { CircuitBreaker, makeSocialCards } from './effect'
import { withFallback } from './fallback'

const url = 'https://speed.example.com'
const TOKEN = 'test-token-not-a-secret'
const token = Redacted.make(TOKEN)
const PUSH = { tokens: ['device-a'], title: 'Hi', body: 'There' }

const speaking = (answer: (request: Request) => Response | Promise<Response>) => {
  const seen: Request[] = []
  const fake = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    seen.push(request)
    return answer(request)
  }
  return { fetch: Object.assign(fake, { preconnect: () => {} }), seen }
}
const queued = () => Response.json({ job_id: 'j1' }, { status: 202 })
/** Answers never, until the call is stopped. */
const silent = (request: Request) =>
  new Promise<Response>((_, reject) => request.signal.addEventListener('abort', () => reject(new Error('stopped'))))
const problem = <A>(effect: Effect.Effect<A, SpeedProblem>) => Effect.runPromise(Effect.flip(effect))

describe('kit/speed/client/effect', () => {
  test('queues a push', async () => {
    const { fetch, seen } = speaking(queued)
    const speed = await Effect.runPromise(makeSpeed({ url, token, fetch }))
    expect(await Effect.runPromise(speed.sendPush(PUSH))).toEqual({ job_id: 'j1' })
    expect(seen[0]?.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  test('each problem has its own type, and none holds the token', async () => {
    const answer = async (response: () => Response) => {
      const speed = await Effect.runPromise(makeSpeed({ url, token, fetch: speaking(response).fetch }))
      return problem(speed.sendPush(PUSH))
    }
    const refused = await answer(() => Response.json({ message: 'Unauthenticated.' }, { status: 401 }))
    expect(refused).toMatchObject({ _tag: 'SpeedFailed', error: { code: 'unauthenticated' } })
    const down = await answer(() => new Response('down', { status: 503 }))
    expect(down).toMatchObject({ error: { code: 'unavailable' } })
    expect((await problem((await Effect.runPromise(makeSpeed())).sendPush(PUSH)))._tag).toBe('SpeedNotConfigured')
    const unsafe = await Effect.runPromise(Effect.flip(makeSpeed({ url, token: Redacted.make('a bad token') })))
    expect(unsafe._tag).toBe('SpeedMisconfigured')
    for (const one of [refused, down, unsafe]) expect(Bun.inspect(one)).not.toMatch(/test-token|bad token/)
  })

  test('at the deadline, by Effect’s clock, the request is stopped, and it is sent once', async () => {
    const { fetch, seen } = speaking(silent)
    const outcome = await Effect.runPromise(
      Effect.gen(function* () {
        const speed = yield* makeSpeed({ url, token, fetch })
        const fiber = yield* Effect.forkChild(Effect.flip(speed.sendPush(PUSH)), { startImmediately: true })
        yield* Effect.promise(() => Bun.sleep(5))
        yield* TestClock.adjust('1499 millis')
        const before = seen[0]?.signal.aborted
        yield* TestClock.adjust('1 millis')
        return { before, problem: yield* Fiber.join(fiber) }
      }).pipe(Effect.provide(TestClock.layer())),
    )
    expect(outcome.before).toBe(false)
    expect(outcome.problem._tag).toBe('SpeedTimedOut')
    expect(seen).toHaveLength(1)
    expect(seen[0]?.signal.aborted).toBe(true)
  })

  test('an answer without a job id counts against Speed, each time', async () => {
    const { fetch, seen } = speaking(() => Response.json({}, { status: 202 }))
    const speed = createSpeedClient({ url, token: TOKEN, fetch })
    for (let i = 0; i < 3; i++) expect(await speed.sendPush(PUSH)).toMatchObject({ reason: 'error', error: { code: 'bad_response' } })
    expect(await speed.sendPush(PUSH)).toEqual({ ok: false, reason: 'breaker-open' })
    expect(seen).toHaveLength(3)
  })
})

describe('a trial call that is stopped', () => {
  /** Three failures, half a minute later: one call may go. */
  const waiting = () => {
    let now = 0
    const breaker = new CircuitBreaker({ now: () => now })
    for (let i = 0; i < 3; i++) breaker.failure()
    now = 31_000
    return breaker
  }

  test('leaves the trial to the next one', async () => {
    const breaker = waiting()
    let answer: (request: Request) => Response | Promise<Response> = silent
    const speed = createSpeedClient({ url, token: TOKEN, breaker, fetch: speaking((request) => answer(request)).fetch })
    const stop = new AbortController()
    const pending = speed.sendPush(PUSH, { signal: stop.signal })
    // Only one at a time
    expect(await speed.sendPush(PUSH)).toEqual({ ok: false, reason: 'breaker-open' })
    stop.abort()
    expect(await pending).toMatchObject({ reason: 'error', error: { code: 'canceled' } })
    expect(breaker.state).toBe('half-open')
    answer = queued
    expect(await speed.sendPush(PUSH)).toEqual({ ok: true, data: { job_id: 'j1' } })
    expect(breaker.state).toBe('closed')
  })

  test('an older call that is stopped meanwhile lets no second one go', async () => {
    let now = 0
    const breaker = new CircuitBreaker({ now: () => now })
    const speed = createSpeedClient({ url, token: TOKEN, breaker, fetch: speaking(silent).fetch })
    const stop = new AbortController()
    const older = speed.sendPush(PUSH, { signal: stop.signal })
    for (let i = 0; i < 3; i++) breaker.failure()
    now = 31_000
    expect(breaker.allow()).toBe(true)
    stop.abort()
    await older
    expect(breaker.allow()).toBe(false)
  })

  test('the same with Effect', async () => {
    const breaker = waiting()
    await Effect.runPromise(
      Effect.gen(function* () {
        const speed = yield* makeSpeed({ url, token, breaker, fetch: speaking(silent).fetch })
        const fiber = yield* Effect.forkChild(speed.sendPush(PUSH), { startImmediately: true })
        yield* Effect.promise(() => Bun.sleep(5))
        yield* Fiber.interrupt(fiber)
      }),
    )
    expect(breaker.allow()).toBe(true)
  })
})

describe('what JavaScript callers may count on', () => {
  const image = { url: 'https://example.com/a.png', width: 1, height: 1 }
  const own = { url: 'https://example.com/own.png', width: 1, height: 1 }

  test('a deadline in a string is a number, and one without end is none', async () => {
    const loose = (timeoutMs: unknown) => ({ timeoutMs }) as { timeoutMs: number }
    expect((await withFallback(async () => image, own, loose('1500'))).fromSpeed).toBe(true)
    expect((await withFallback(() => new Promise(() => {}), own, loose(Infinity))).fromSpeed).toBe(false)
    const { fetch, seen } = speaking(queued)
    expect((await createSpeedClient({ url, token: TOKEN, fetch, ...loose('1500') }).sendPush(PUSH)).ok).toBe(true)
    expect(seen).toHaveLength(1)
  })

  test('a call that names no signal gets one all the same', async () => {
    let signal: unknown
    await withFallback(
      (...given) => {
        signal = given[0]
        return new Promise(() => {})
      },
      own,
      { timeoutMs: 5 },
    )
    expect(signal instanceof AbortSignal && signal.aborted).toBe(true)
  })

  test('a counter keeps its `this`', async () => {
    const counter = {
      n: 0,
      timeoutMs: 5,
      onFallback() {
        this.n++
      },
    }
    await withFallback(null, own, counter)
    expect(counter.n).toBe(1)
  })
})

describe('kit/speed/effect', () => {
  const input = { locale: 'en', page: { title: 'Animals' } } as const
  const own = { url: 'https://example.com/og.png' }

  test('a request that stops by itself counts against Speed', async () => {
    const aborted = speaking(() => Promise.reject(new DOMException('gone', 'AbortError')))
    const cards = await Effect.runPromise(makeSocialCards({ url, token, fetch: aborted.fetch }))
    for (let i = 0; i < 4; i++) await Effect.runPromise(cards.getCardOr(input, own))
    expect(aborted.seen).toHaveLength(3)
  })

  test('wrong input says nothing about Speed', async () => {
    const breaker = new CircuitBreaker({ failures: 1, openMs: 0 })
    breaker.failure()
    const cards = await Effect.runPromise(makeSocialCards({ url, token, breaker, fetch: speaking(queued).fetch }))
    const wrong = { ...input, format: 'round' } as unknown as typeof input
    expect(await problem(cards.getCard(wrong))).toMatchObject({ error: { code: 'invalid_input' } })
    expect(breaker.state).toBe('half-open')
  })

  test('a card or its problem, and an image whatever happens', async () => {
    const down = speaking(() => new Response('down', { status: 503 }))
    const reasons: string[] = []
    const cards = await Effect.runPromise(
      makeSocialCards({ url, token, fetch: down.fetch, onFallback: (reason) => void reasons.push(reason) }),
    )
    expect(await Effect.runPromise(cards.getCardOr(input, own))).toEqual({ ...own, width: 1200, height: 630, fromSpeed: false })
    expect(await problem(cards.getCard(input))).toMatchObject({ _tag: 'SpeedFailed', error: { code: 'unavailable' } })
    await Effect.runPromise(cards.getCardOr(input, own))
    expect((await problem(cards.getCard(input)))._tag).toBe('SpeedSkipped')
    expect((await Effect.runPromise(cards.getCardOr(input, own))).fromSpeed).toBe(false)
    expect(reasons).toEqual(['error', 'error', 'breaker-open'])
    expect(down.seen).toHaveLength(3)
  })
})
