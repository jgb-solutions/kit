import { describe, expect, test } from 'bun:test'
import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import {
  CircuitBreaker,
  colorImage,
  createSocialCardsClient,
  SpeedError,
  withFallback,
  type FallbackReason,
  type SocialCard,
  type SpeedErrorCode,
} from './speed'
import {
  CardFormat,
  GetCardRequestSchema,
  GetCardResponseSchema,
  Locale,
  type GetCardRequest,
} from './speed/gen/speed/socialcards/v1/social_cards_pb.js'

const URL_BASE = 'https://speed.example.com'
const TOKEN = 'test-token-not-a-secret'

/** One gRPC-Web frame: a flag byte, the length (4 bytes, big-endian), then the bytes. */
function frame(flag: number, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(5 + bytes.length)
  out[0] = flag
  new DataView(out.buffer).setUint32(1, bytes.length)
  out.set(bytes, 5)
  return out
}
const trailer = (status: number, message = '') =>
  frame(0x80, new TextEncoder().encode(`grpc-status: ${status}\r\ngrpc-message: ${encodeURIComponent(message)}\r\n`))
const GRPC_WEB = { 'content-type': 'application/grpc-web+proto' }

type Seen = { url: string; headers: Headers; redirect: RequestRedirect | undefined; request: GetCardRequest }

/** A fake fetch that answers as Speed would, and records what it was sent. */
function fakeSpeed(answer: (request: GetCardRequest) => Response | Promise<Response>) {
  const seen: Seen[] = []
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = new Uint8Array(init?.body as ArrayBuffer)
    const request = fromBinary(GetCardRequestSchema, body.subarray(5))
    seen.push({ url: String(input), headers: new Headers(init?.headers), redirect: init?.redirect, request })
    return answer(request)
  }) as typeof globalThis.fetch
  return { fetch, seen }
}
const card = (fields: Partial<SocialCard> = {}) =>
  new Response(
    new Blob([
      frame(
        0,
        toBinary(
          GetCardResponseSchema,
          create(GetCardResponseSchema, {
            url: 'https://cards.example.com/app/socialcards/link/en/abc.png',
            width: 1200,
            height: 630,
            contentType: 'image/png',
            created: true,
            key: 'app/socialcards/link/en/abc.png',
            ...fields,
          }),
        ),
      ),
      trailer(0),
    ]),
    { headers: GRPC_WEB },
  )
/** A trailers-only error, as gRPC servers send one. */
const failure = (status: number, message: string) =>
  new Response(null, { headers: { ...GRPC_WEB, 'grpc-status': String(status), 'grpc-message': encodeURIComponent(message) } })

describe('createSocialCardsClient', () => {
  test('sends the request to the GetCard method, with the Bearer token', async () => {
    const speed = fakeSpeed(() => card())
    const cards = createSocialCardsClient({ url: `${URL_BASE}/`, token: TOKEN, fetch: speed.fetch })
    await cards.getCard({ locale: 'fr', format: 'story', emoji: { emoji: '😀', title: 'Visage souriant', label: 'Smileys' } })
    const [call] = speed.seen
    expect(call?.url).toBe(`${URL_BASE}/speed.socialcards.v1.SocialCardService/GetCard`)
    expect(call?.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(call?.headers.get('grpc-timeout')).toBe('1500m')
    expect(call?.request.locale).toBe(Locale.FR)
    expect(call?.request.format).toBe(CardFormat.STORY)
    expect(call?.request.template.case).toBe('emoji')
    expect(call?.request.template.value).toMatchObject({ emoji: '😀', title: 'Visage souriant', subtitle: '', label: 'Smileys' })
  })

  test('a page card, in the link shape when no format is given', async () => {
    const speed = fakeSpeed(() => card())
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: speed.fetch, timeoutMs: 800 })
    await cards.getCard({ locale: 'ht', page: { title: 'Bèt', emoji: ['🐶', '🐱'] } })
    const [call] = speed.seen
    expect(call?.headers.get('grpc-timeout')).toBe('800m')
    expect(call?.request.format).toBe(CardFormat.LINK)
    expect(call?.request.locale).toBe(Locale.HT)
    expect(call?.request.template.case).toBe('page')
    expect(call?.request.template.value).toMatchObject({ title: 'Bèt', subtitle: '', emoji: ['🐶', '🐱'] })
  })

  test("sends the page's address when given, and an empty one when not", async () => {
    const speed = fakeSpeed(() => card())
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: speed.fetch })
    await cards.getCard({ locale: 'fr', emoji: { emoji: '🧨', title: 'Pétard', address: 'example.com/fr/emoji/petard' } })
    await cards.getCardOr({ locale: 'en', page: { title: 'Animals', address: 'example.com/en/animals' } }, { url: '/og.png' })
    await cards.getCard({ locale: 'en', page: { title: 'Home' } })
    expect(speed.seen.map((call) => call.request.template.value?.address)).toEqual([
      'example.com/fr/emoji/petard',
      'example.com/en/animals',
      '',
    ])
  })

  test('maps the answer', async () => {
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => card({ created: false })).fetch })
    expect(await cards.getCard({ locale: 'en', page: { title: 'Home' } })).toEqual({
      url: 'https://cards.example.com/app/socialcards/link/en/abc.png',
      width: 1200,
      height: 630,
      contentType: 'image/png',
      created: false,
      key: 'app/socialcards/link/en/abc.png',
    })
  })

  test('an answer without an HTTPS address or a size is refused', async () => {
    for (const fields of [{ url: 'javascript:alert(1)' }, { url: 'http://cards.example.com/a.png' }, { url: '' }, { width: 0 }]) {
      const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => card(fields)).fetch })
      const error = await cards.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(SpeedError)
      expect((error as SpeedError).code).toBe('bad_response')
    }
  })

  test('maps Speed errors to codes, and never puts the token in the message', async () => {
    const cases: [number, SpeedErrorCode][] = [
      [16, 'unauthenticated'],
      [7, 'forbidden'],
      [3, 'invalid_input'],
      [8, 'rate_limited'],
      [14, 'unavailable'],
      [13, 'failed'],
    ]
    for (const [status, code] of cases) {
      const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => failure(status, 'no')).fetch })
      const error = await cards.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(SpeedError)
      expect((error as SpeedError).code).toBe(code)
      expect((error as SpeedError).message).not.toContain(TOKEN)
    }
  })

  test('an HTTP error or a network failure is a SpeedError too', async () => {
    const down = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => new Response('', { status: 503 })).fetch })
    expect(((await down.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)) as SpeedError).code).toBe(
      'unavailable',
    )
    const offline = createSocialCardsClient({
      url: URL_BASE,
      token: TOKEN,
      fetch: (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof globalThis.fetch,
    })
    expect(await offline.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)).toBeInstanceOf(SpeedError)
  })

  test('never follows a redirect, so the token stays with Speed', async () => {
    const speed = fakeSpeed(() => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.com/' } }))
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: speed.fetch })
    const error = await cards.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)
    expect((error as SpeedError).code).toBe('unavailable')
    // 'manual', not Connect's 'error': Workers without the fetch_redirect_error flag refuse 'error' outright.
    expect(speed.seen.map((call) => [call.url, call.redirect])).toEqual([
      [`${URL_BASE}/speed.socialcards.v1.SocialCardService/GetCard`, 'manual'],
    ])
  })

  test('gives up at the deadline, once (no retry)', async () => {
    let calls = 0
    const hang = ((_input: RequestInfo | URL, init?: RequestInit) => {
      calls++
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
    }) as typeof globalThis.fetch
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: hang, timeoutMs: 30 })
    const started = performance.now()
    const error = await cards.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)
    expect((error as SpeedError).code).toBe('timeout')
    expect(performance.now() - started).toBeLessThan(1000)
    expect(calls).toBe(1)
  })

  test('refuses unsafe settings before any call', () => {
    const ok = { url: URL_BASE, token: TOKEN }
    for (const url of [
      'http://speed.example.com',
      'http://localhost.example.com',
      'ftp://speed.example.com',
      'not a url',
      'https://user:pw@speed.example.com',
      'https://speed.example.com/?a=1',
      'https://speed.example.com/#x',
    ])
      expect(() => createSocialCardsClient({ ...ok, url })).toThrow(SpeedError)
    for (const token of ['a b', 'a\r\nx-evil: 1', 'tokĀen']) expect(() => createSocialCardsClient({ ...ok, token })).toThrow(SpeedError)
    expect(() => createSocialCardsClient({ ...ok, timeoutMs: 0 })).toThrow(SpeedError)
    // Plain HTTP is allowed on the machine itself, for development.
    expect(() => createSocialCardsClient({ ...ok, url: 'http://localhost:8080' })).not.toThrow()
    expect(() => createSocialCardsClient({ ...ok, url: 'http://127.0.0.1:8080' })).not.toThrow()
  })

  test('an unsafe setting never shows the token', () => {
    try {
      createSocialCardsClient({ url: 'http://speed.example.com', token: TOKEN })
    } catch (error) {
      expect(String(error)).not.toContain(TOKEN)
    }
  })

  test('a malformed key or an address with a password is a bad response', async () => {
    for (const fields of [{ key: '../../etc/passwd' }, { key: 'a b.png' }, { url: 'https://u:p@cards.example.com/a.png' }]) {
      const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => card(fields)).fetch })
      expect(((await cards.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)) as SpeedError).code).toBe(
        'bad_response',
      )
    }
  })

  test('ends on time even with a fetch that ignores the abort signal', async () => {
    const deaf = (() => new Promise<Response>(() => {})) as unknown as typeof globalThis.fetch
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: deaf, timeoutMs: 30 })
    const started = performance.now()
    expect(((await cards.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)) as SpeedError).code).toBe('timeout')
    expect(performance.now() - started).toBeLessThan(1000)
  })

  test("the caller's own signal cancels the call", async () => {
    const hang = ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
      )) as typeof globalThis.fetch
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: hang })
    const controller = new AbortController()
    const call = cards.getCard({ locale: 'en', page: { title: 'Home' } }, { signal: controller.signal }).catch((e: unknown) => e)
    controller.abort()
    expect(((await call) as SpeedError).code).toBe('canceled')
  })

  test('without SPEED_URL or SPEED_TOKEN, getCard says so', async () => {
    for (const settings of [{}, { url: URL_BASE }, { token: TOKEN }, { url: '', token: '' }]) {
      const cards = createSocialCardsClient(settings)
      expect(((await cards.getCard({ locale: 'en', page: { title: 'Home' } }).catch((e: unknown) => e)) as SpeedError).code).toBe(
        'not_configured',
      )
    }
  })
})

describe('getCardOr: the failover', () => {
  const input = { locale: 'en', page: { title: 'Home' } } as const
  const hang = ((_: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
    )) as typeof globalThis.fetch

  test("Speed's card, marked as from Speed", async () => {
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => card()).fetch })
    expect(await cards.getCardOr(input, { url: 'https://example.com/og.png' })).toEqual({
      url: 'https://cards.example.com/app/socialcards/link/en/abc.png',
      width: 1200,
      height: 630,
      fromSpeed: true,
    })
  })

  test("the app's image, sized to the format, on an error or a timeout; and why", async () => {
    const reasons: FallbackReason[] = []
    const onFallback = (reason: FallbackReason) => reasons.push(reason)
    const down = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => failure(14, 'down')).fetch, onFallback })
    expect(await down.getCardOr({ ...input, format: 'square' }, { url: 'https://example.com/logo-on-brand.png' })).toEqual({
      url: 'https://example.com/logo-on-brand.png',
      width: 1080,
      height: 1080,
      fromSpeed: false,
    })
    const slow = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: hang, timeoutMs: 20, onFallback })
    const started = performance.now()
    expect((await slow.getCardOr(input, { url: 'https://example.com/og.png', width: 600, height: 315 })).width).toBe(600)
    expect(performance.now() - started).toBeLessThan(1000)
    expect(reasons).toEqual(['error', 'timeout'])
  })

  test('a colour becomes an inline image of the format', async () => {
    const down = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => failure(13, 'oops')).fetch })
    const image = await down.getCardOr({ ...input, format: 'story' }, { color: '#1f6feb' })
    expect(image).toMatchObject({ width: 1080, height: 1920, fromSpeed: false })
    expect(decodeURIComponent(image.url)).toBe(
      'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="100%" height="100%" fill="#1f6feb"/></svg>',
    )
  })

  test('not set up yet: the fallback at once, without a call', async () => {
    const reasons: FallbackReason[] = []
    const cards = createSocialCardsClient({ url: undefined, token: undefined, onFallback: (reason) => reasons.push(reason) })
    expect((await cards.getCardOr(input, { url: '/og.png' })).url).toBe('/og.png')
    expect(reasons).toEqual(['not-configured'])
  })

  test('never throws: a refused input, a throwing counter, a bad colour', async () => {
    const cards = createSocialCardsClient({
      url: URL_BASE,
      token: TOKEN,
      fetch: fakeSpeed(() => card()).fetch,
      onFallback: () => {
        throw new Error('counter down')
      },
    })
    // @ts-expect-error: a locale Speed doesn't have
    expect((await cards.getCardOr({ locale: 'de', page: { title: 'Start' } }, { url: '/og.png' })).url).toBe('/og.png')
    const down = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => failure(14, 'down')).fetch })
    expect((await down.getCardOr(input, { color: 'red"/><script>' })).url).toStartWith('data:image/svg+xml,')
  })

  test('after 3 failures in 30 s, Speed is skipped for 30 s, then tried once', async () => {
    let now = 1_000_000
    const reasons: FallbackReason[] = []
    let answer: () => Response = () => failure(14, 'down')
    const speed = fakeSpeed(() => answer())
    const cards = createSocialCardsClient({
      url: URL_BASE,
      token: TOKEN,
      fetch: speed.fetch,
      breaker: new CircuitBreaker({ now: () => now }),
      onFallback: (reason) => reasons.push(reason),
    })
    for (let i = 0; i < 4; i++) await cards.getCardOr(input, { url: '/og.png' })
    expect(speed.seen).toHaveLength(3)
    expect(reasons).toEqual(['error', 'error', 'error', 'breaker-open'])
    now += 29_000
    await cards.getCardOr(input, { url: '/og.png' })
    expect(speed.seen).toHaveLength(3)
    now += 2_000
    answer = () => card()
    expect((await cards.getCardOr(input, { url: '/og.png' })).fromSpeed).toBe(true)
    expect(speed.seen).toHaveLength(4)
    expect((await cards.getCardOr(input, { url: '/og.png' })).fromSpeed).toBe(true)
  })
})

describe('CircuitBreaker', () => {
  test('failures spread over more than the window never open it', () => {
    let now = 0
    const breaker = new CircuitBreaker({ now: () => now })
    for (let i = 0; i < 10; i++) {
      breaker.failure()
      now += 16_000
    }
    expect(breaker.state).toBe('closed')
  })

  test('half-open lets one trial through; a failed trial opens it again', () => {
    let now = 0
    const breaker = new CircuitBreaker({ now: () => now })
    for (let i = 0; i < 3; i++) breaker.failure()
    expect(breaker.allow()).toBe(false)
    now += 30_000
    expect(breaker.state).toBe('half-open')
    expect(breaker.allow()).toBe(true)
    expect(breaker.allow()).toBe(false)
    breaker.failure()
    expect(breaker.state).toBe('open')
    now += 30_000
    expect(breaker.allow()).toBe(true)
    breaker.success()
    expect(breaker.state).toBe('closed')
  })
})

describe('withFallback, for any Speed feature', () => {
  test('never waits past its deadline, even for a call that never settles', async () => {
    const started = performance.now()
    const image = await withFallback(() => new Promise(() => {}), { url: '/poster.png', width: 400, height: 600 }, { timeoutMs: 20 })
    expect(image).toEqual({ url: '/poster.png', width: 400, height: 600, fromSpeed: false })
    expect(performance.now() - started).toBeLessThan(1000)
  })

  test('an invalid input falls back without counting against Speed', async () => {
    const breaker = new CircuitBreaker()
    for (let i = 0; i < 5; i++)
      await withFallback(
        () => Promise.reject(new SpeedError('invalid_input', 'too long')),
        { color: '#000', width: 1, height: 1 },
        { timeoutMs: 50, breaker },
      )
    expect(breaker.state).toBe('closed')
  })

  test('colorImage accepts hex colours only', () => {
    expect(() => colorImage('#abc', 10, 10)).not.toThrow()
    expect(() => colorImage('#aabbccdd', 10, 10)).not.toThrow()
    for (const color of ['red', '#ab', 'url(x)', '#abc"/><script>']) expect(() => colorImage(color, 10, 10)).toThrow(SpeedError)
    expect(() => colorImage('#abc', 0, 10)).toThrow(SpeedError)
  })
})
