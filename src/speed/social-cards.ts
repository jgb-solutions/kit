import { Code, ConnectError, createClient, type Interceptor } from '@connectrpc/connect'
import { createGrpcWebTransport } from '@connectrpc/connect-web'
import { CardFormat, Locale, SocialCardService, type GetCardRequest } from './gen/speed/socialcards/v1/social_cards_pb.js'

/** The languages a card can be drawn in. Its text arrives already translated into it. */
export type CardLocale = 'en' | 'fr' | 'es' | 'ht'

/**
 * The shape each network wants, every one a PNG: `link` 1200×630 (og:image, twitter:image), `square`
 * 1080×1080, `portrait` 1000×1500 (Pinterest pins), `story` 1080×1920 (stories and reels).
 */
export type CardShape = 'link' | 'square' | 'portrait' | 'story'

/** A page about one emoji: the emoji drawn large beside its name. */
export type EmojiCardInput = {
  /** One emoji (a flag or a ZWJ sequence counts as one), at most 16 code points. */
  emoji: string
  /** Its name, 1 to 80 characters. */
  title: string
  /** A short line under the name, up to 160 characters. */
  subtitle?: string
  /** A small line above the name (its category, say), up to 40 characters. */
  label?: string
}

/** Any other page (home, category, list): a title, a line and up to 4 emoji. */
export type PageCardInput = {
  /** 1 to 80 characters. */
  title: string
  /** Up to 160 characters. */
  subtitle?: string
  /** 0 to 4 emoji. */
  emoji?: readonly string[]
}

/** What to draw: one typed template, never HTML. The app's colours, logo and fonts live in Speed. */
export type GetCardInput = {
  locale: CardLocale
  /** `link` when left out. */
  format?: CardShape
} & ({ emoji: EmojiCardInput; page?: never } | { page: PageCardInput; emoji?: never })

export type SocialCard = {
  /** The stored card's public HTTPS address: the same input always gives the same one. */
  url: string
  /** In pixels, for og:image:width and og:image:height. */
  width: number
  height: number
  /** `image/png` for now. */
  contentType: string
  /** True when this call drew and stored the card, false when it already existed. */
  created: boolean
  /** Where Speed stored it: `<app>/socialcards/<format>/<locale>/<hash>.png`. A good cache key's value. */
  key: string
}

/**
 * Why a call failed. `timeout`: no answer within the deadline. `unauthenticated` / `forbidden`: the
 * token is wrong or isn't allowed this. `invalid_input`: Speed refused the input (too long, an emoji it
 * has no artwork for). `rate_limited`, `unavailable`: try again later. `bad_response`: Speed answered
 * with something that isn't a card. `failed`: anything else.
 */
export type SpeedErrorCode =
  'timeout' | 'unauthenticated' | 'forbidden' | 'invalid_input' | 'rate_limited' | 'unavailable' | 'bad_response' | 'failed'

/** A Speed call that failed. The message never holds the token. */
export class SpeedError extends Error {
  override readonly name = 'SpeedError'
  constructor(
    readonly code: SpeedErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options)
  }
}

export type SpeedClientOptions = {
  /** Speed's base address (`SPEED_URL`): `https://…`, or `http://` on localhost for development. */
  url: string
  /** The app's key (`SPEED_TOKEN`), sent as `authorization: Bearer …`. A secret: keep it server-side. */
  token: string
  /** How long a call may take before it gives up, in milliseconds. 1500 by default. No call is retried. */
  timeoutMs?: number
  /** The fetch to call through. The runtime's own by default; tests pass a fake. */
  fetch?: typeof globalThis.fetch
}

export type SocialCardsClient = {
  /** The card for this input, drawn first if Speed doesn't have it yet. Throws a SpeedError. */
  getCard(input: GetCardInput, options?: { signal?: AbortSignal }): Promise<SocialCard>
}

export const DEFAULT_TIMEOUT_MS = 1500

const LOCALES: Record<CardLocale, Locale> = { en: Locale.EN, fr: Locale.FR, es: Locale.ES, ht: Locale.HT }
const FORMATS: Record<CardShape, CardFormat> = {
  link: CardFormat.LINK,
  square: CardFormat.SQUARE,
  portrait: CardFormat.PORTRAIT,
  story: CardFormat.STORY,
}
const CODES: Partial<Record<Code, SpeedErrorCode>> = {
  [Code.DeadlineExceeded]: 'timeout',
  [Code.Canceled]: 'timeout',
  [Code.Unauthenticated]: 'unauthenticated',
  [Code.PermissionDenied]: 'forbidden',
  [Code.InvalidArgument]: 'invalid_input',
  [Code.OutOfRange]: 'invalid_input',
  [Code.FailedPrecondition]: 'invalid_input',
  [Code.ResourceExhausted]: 'rate_limited',
  [Code.Unavailable]: 'unavailable',
}

/** The base address, checked: HTTPS, or plain HTTP on the machine itself; no user name, password, query or fragment. */
function baseUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new SpeedError('failed', 'Speed: url is not an address')
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    throw new SpeedError('failed', 'Speed: url must use https (http only on localhost)')
  if (url.username || url.password || url.search || url.hash)
    throw new SpeedError('failed', 'Speed: url must not carry a user name, password, query or fragment')
  return url.href.replace(/\/+$/, '')
}

/** The wire request for an input. */
export function toRequest(input: GetCardInput): Omit<GetCardRequest, '$typeName'> {
  const locale = LOCALES[input.locale]
  const format = FORMATS[input.format ?? 'link']
  if (locale === undefined) throw new SpeedError('invalid_input', `Speed: unknown locale ${JSON.stringify(input.locale)}`)
  if (format === undefined) throw new SpeedError('invalid_input', `Speed: unknown format ${JSON.stringify(input.format)}`)
  if (input.emoji) {
    const { emoji, title, subtitle = '', label = '' } = input.emoji
    return {
      locale,
      format,
      template: { case: 'emoji', value: { $typeName: 'speed.socialcards.v1.EmojiCard', emoji, title, subtitle, label } },
    }
  }
  if (input.page) {
    const { title, subtitle = '', emoji = [] } = input.page
    return {
      locale,
      format,
      template: { case: 'page', value: { $typeName: 'speed.socialcards.v1.PageCard', title, subtitle, emoji: [...emoji] } },
    }
  }
  throw new SpeedError('invalid_input', 'Speed: give an emoji or a page template')
}

/**
 * The fetch the transport calls. Connect asks for `redirect: 'error'`, which Cloudflare Workers refuse
 * before any request is sent unless the Worker sets the `fetch_redirect_error` flag (on by default only
 * from the 2026-12-22 compatibility date). So the request goes out with `redirect: 'manual'`, and a
 * redirect is refused here: the token is never sent on to another address, on any runtime. The
 * runtime's fetch is looked up at call time and called as a plain function (no `this` to lose on Workers).
 */
function noRedirects(given: typeof globalThis.fetch | undefined): typeof globalThis.fetch {
  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const fetch = given ?? globalThis.fetch
    const response = await fetch(input, { ...init, redirect: 'manual' })
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400))
      throw new ConnectError(`Speed answered with a redirect (${response.status})`, Code.Unavailable)
    return response
  }
  // Typed as the runtime's fetch (Bun's carries extra members such as `preconnect`).
  return Object.assign(send, globalThis.fetch)
}

/** A Connect error, or anything else a call threw, as a SpeedError. */
export function toSpeedError(error: unknown): SpeedError {
  if (error instanceof SpeedError) return error
  const connect = ConnectError.from(error)
  return new SpeedError(CODES[connect.code] ?? 'failed', `Speed: ${connect.rawMessage || Code[connect.code]}`, { cause: error })
}

/**
 * A client for Speed's social cards, over gRPC-Web on fetch (Cloudflare Workers, Bun, Node). Call it
 * on the server only: the token is the app's key.
 *
 *   const cards = createSocialCardsClient({ url: env.SPEED_URL, token: env.SPEED_TOKEN })
 *   const image = await socialCardOr('/og.png', cards.getCard({ locale: 'en', page: { title: 'Animals' } }))
 */
export function createSocialCardsClient(options: SpeedClientOptions): SocialCardsClient {
  const base = baseUrl(options.url)
  const token = options.token.trim()
  if (!token || /[\s\u0000-\u001f\u007f]/.test(token))
    throw new SpeedError('failed', 'Speed: token is empty or has spaces or control characters')
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!(timeoutMs > 0)) throw new SpeedError('failed', 'Speed: timeoutMs must be above 0')
  const auth: Interceptor = (next) => (request) => {
    request.header.set('authorization', `Bearer ${token}`)
    return next(request)
  }
  const client = createClient(
    SocialCardService,
    createGrpcWebTransport({
      baseUrl: base,
      fetch: noRedirects(options.fetch),
      interceptors: [auth],
      defaultTimeoutMs: timeoutMs,
    }),
  )
  return {
    async getCard(input, callOptions = {}) {
      const request = toRequest(input)
      let response
      try {
        response = await client.getCard(request, callOptions.signal ? { signal: callOptions.signal } : {})
      } catch (error) {
        throw toSpeedError(error)
      }
      let url: URL | undefined
      try {
        url = new URL(response.url)
      } catch {
        url = undefined
      }
      if (url?.protocol !== 'https:' || !response.width || !response.height)
        throw new SpeedError('bad_response', 'Speed: the answer has no HTTPS card address or no size')
      return {
        url: url.href,
        width: response.width,
        height: response.height,
        contentType: response.contentType,
        created: response.created,
        key: response.key,
      }
    },
  }
}

/**
 * The card's URL, or `fallback` (the app's own default card) when the call fails or times out, so a
 * page never fails or waits because of Speed. Never throws; `onError` hears what went wrong (log its
 * `code`, never the request's token).
 */
export async function socialCardOr(fallback: string, card: Promise<SocialCard>, onError?: (error: SpeedError) => void): Promise<string> {
  try {
    return (await card).url
  } catch (error) {
    try {
      onError?.(toSpeedError(error))
    } catch {
      // A logger that throws must not break the page either.
    }
    return fallback
  }
}
