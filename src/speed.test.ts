import { describe, expect, test } from 'bun:test'
import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import { createSocialCardsClient, socialCardOr, SpeedError, type SocialCard, type SpeedErrorCode } from './speed'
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
      'ftp://speed.example.com',
      'not a url',
      'https://user:pw@speed.example.com',
      'https://speed.example.com/?a=1',
      'https://speed.example.com/#x',
    ])
      expect(() => createSocialCardsClient({ ...ok, url })).toThrow(SpeedError)
    for (const token of ['', '  ', 'a b', 'a\r\nx-evil: 1']) expect(() => createSocialCardsClient({ ...ok, token })).toThrow(SpeedError)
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
})

describe('socialCardOr', () => {
  const input = { locale: 'en', page: { title: 'Home' } } as const

  test("returns the card's URL when Speed answers", async () => {
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => card()).fetch })
    expect(await socialCardOr('https://example.com/og.png', cards.getCard(input))).toBe(
      'https://cards.example.com/app/socialcards/link/en/abc.png',
    )
  })

  test('returns the default card on an error or a timeout, and reports why', async () => {
    const seen: SpeedErrorCode[] = []
    const down = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => failure(14, 'down')).fetch })
    expect(await socialCardOr('https://example.com/og.png', down.getCard(input), (e) => seen.push(e.code))).toBe(
      'https://example.com/og.png',
    )
    const hang = ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
      )) as typeof globalThis.fetch
    const slow = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: hang, timeoutMs: 20 })
    expect(await socialCardOr('https://example.com/og.png', slow.getCard(input), (e) => seen.push(e.code))).toBe(
      'https://example.com/og.png',
    )
    expect(seen).toEqual(['unavailable', 'timeout'])
  })

  test('never throws, even when the logger does or the input was refused', async () => {
    expect(
      await socialCardOr('/og.png', Promise.reject(new Error('boom')), () => {
        throw new Error('logger down')
      }),
    ).toBe('/og.png')
    const cards = createSocialCardsClient({ url: URL_BASE, token: TOKEN, fetch: fakeSpeed(() => card()).fetch })
    // @ts-expect-error: a locale Speed doesn't have
    expect(await socialCardOr('/og.png', cards.getCard({ locale: 'de', page: { title: 'Start' } }))).toBe('/og.png')
  })
})
