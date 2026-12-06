import { createClient } from '@connectrpc/connect'
import { SpeedError } from './errors'
import { withFallback, type SpeedImage } from './fallback'
import { callSpeed, checkImageUrl, connect, type SpeedClientOptions } from './transport'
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
  /**
   * The page's address in the card's footer, in place of the app's domain: host and path, no scheme
   * (`example.com/fr/emoji/chien`). Up to 80 characters, no spaces, starting with a host name. Part of
   * the card's identity: a different address is a different card.
   */
  address?: string
}

/** Any other page (home, category, list): a title, a line and up to 4 emoji. */
export type PageCardInput = {
  /** 1 to 80 characters. */
  title: string
  /** Up to 160 characters. */
  subtitle?: string
  /** 0 to 4 emoji. */
  emoji?: readonly string[]
  /**
   * The page's address in the card's footer, in place of the app's domain: host and path, no scheme
   * (`example.com/fr/emoji/chien`). Up to 80 characters, no spaces, starting with a host name. Part of
   * the card's identity: a different address is a different card.
   */
  address?: string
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
  /** Where Speed stored it: `<app>/socialcards/<format>/<locale>/<hash>.png`. An identifier, never a file path. */
  key: string
}

/**
 * What a card falls back to, sized to the card's format unless a size is given: the app's own image
 * (its logo on its brand colour is the recommended share image) or a hex colour (for images inside the
 * app's pages only: social networks don't read the inline image a colour becomes).
 */
export type CardFallback = { url: string; width?: number; height?: number } | { color: string }

export type SocialCardsClient = {
  /** The card for this input, drawn first if Speed doesn't have it yet. Throws a SpeedError. */
  getCard(input: GetCardInput, options?: { signal?: AbortSignal }): Promise<SocialCard>
  /**
   * The card, or `fallback` when Speed is slow, failing, skipped by the circuit breaker or not set up.
   * Never throws, never waits past the client's deadline. Check `fromSpeed` before caching it.
   */
  getCardOr(input: GetCardInput, fallback: CardFallback): Promise<SpeedImage>
}

/** Each format's size in pixels, as Speed draws it. */
export const CARD_SIZES: Readonly<Record<CardShape, { width: number; height: number }>> = {
  link: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  portrait: { width: 1000, height: 1500 },
  story: { width: 1080, height: 1920 },
}

const LOCALES: Record<CardLocale, Locale> = { en: Locale.EN, fr: Locale.FR, es: Locale.ES, ht: Locale.HT }
const FORMATS: Record<CardShape, CardFormat> = {
  link: CardFormat.LINK,
  square: CardFormat.SQUARE,
  portrait: CardFormat.PORTRAIT,
  story: CardFormat.STORY,
}
const KEY = /^(?!.*\.\.)[\w./-]+$/

/** The wire request for an input. */
export function toRequest(input: GetCardInput): Omit<GetCardRequest, '$typeName'> {
  const locale = LOCALES[input.locale]
  const format = FORMATS[input.format ?? 'link']
  if (locale === undefined) throw new SpeedError('invalid_input', `Speed: unknown locale ${JSON.stringify(input.locale)}`)
  if (format === undefined) throw new SpeedError('invalid_input', `Speed: unknown format ${JSON.stringify(input.format)}`)
  if (input.emoji) {
    const { emoji, title, subtitle = '', label = '', address = '' } = input.emoji
    return {
      locale,
      format,
      template: { case: 'emoji', value: { $typeName: 'speed.socialcards.v1.EmojiCard', emoji, title, subtitle, label, address } },
    }
  }
  if (input.page) {
    const { title, subtitle = '', emoji = [], address = '' } = input.page
    return {
      locale,
      format,
      template: { case: 'page', value: { $typeName: 'speed.socialcards.v1.PageCard', title, subtitle, emoji: [...emoji], address } },
    }
  }
  throw new SpeedError('invalid_input', 'Speed: give an emoji or a page template')
}

/**
 * A client for Speed's social cards, over gRPC-Web on fetch (Cloudflare Workers, Bun, Node). Server
 * side only: the token is the app's key. Create it once per isolate or process, so its circuit breaker
 * remembers failures across requests.
 *
 *   const cards = createSocialCardsClient({ url: env.SPEED_URL, token: env.SPEED_TOKEN })
 *   const image = await cards.getCardOr({ locale: 'en', page: { title: 'Animals' } }, { url: 'https://example.com/og.png' })
 */
export function createSocialCardsClient(options: SpeedClientOptions = {}): SocialCardsClient {
  const { transport, timeoutMs, breaker, onFallback } = connect(options)
  const client = transport ? createClient(SocialCardService, transport) : null

  async function getCard(input: GetCardInput, callOptions: { signal?: AbortSignal } = {}): Promise<SocialCard> {
    const request = toRequest(input)
    if (!client) throw new SpeedError('not_configured', 'Speed: SPEED_URL or SPEED_TOKEN is not set')
    const response = await callSpeed(timeoutMs, callOptions.signal, (signal) => client.getCard(request, { signal }))
    if (!response.width || !response.height || !KEY.test(response.key))
      throw new SpeedError('bad_response', 'Speed: the answer has no size or a malformed key')
    return {
      url: checkImageUrl(response.url),
      width: response.width,
      height: response.height,
      contentType: response.contentType,
      created: response.created,
      key: response.key,
    }
  }

  return {
    getCard,
    getCardOr(input, fallback) {
      const size = CARD_SIZES[input.format ?? 'link'] ?? CARD_SIZES.link
      const sized =
        'color' in fallback
          ? { color: fallback.color, ...size }
          : { url: fallback.url, width: fallback.width ?? size.width, height: fallback.height ?? size.height }
      return withFallback(client ? (signal) => getCard(input, { signal }) : null, sized, { timeoutMs, breaker, onFallback })
    },
  }
}
