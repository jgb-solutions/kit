/** Speed's social cards without the calls: what goes in, what comes out. */
import { SpeedError } from './errors'
import type { Fallback } from './fallback'
import { CardFormat, Locale, type GetCardRequest, type GetCardResponse } from './gen/speed/socialcards/v1/social_cards_pb.js'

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

/** Speed's answer, checked. */
export function toCard(response: GetCardResponse): SocialCard {
  const { width, height, key, contentType, created } = response
  if (!width || !height || !KEY.test(key)) throw new SpeedError('bad_response', 'Speed: the answer has no size or a malformed key')
  return { url: checkImageUrl(response.url), width, height, contentType, created, key }
}

/** A URL Speed returned for an image: HTTPS, no user name or password. */
function checkImageUrl(raw: string): string {
  let url: URL | undefined
  try {
    url = new URL(raw)
  } catch {
    url = undefined
  }
  if (url?.protocol !== 'https:' || url.username || url.password)
    throw new SpeedError('bad_response', 'Speed: the answer has no HTTPS image address')
  return url.href
}

/** The fallback, in the card's size unless it has its own. */
export function sizedFallback(input: GetCardInput, fallback: CardFallback): Fallback {
  const size = CARD_SIZES[input.format ?? 'link'] ?? CARD_SIZES.link
  return 'color' in fallback
    ? { color: fallback.color, ...size }
    : { url: fallback.url, width: fallback.width ?? size.width, height: fallback.height ?? size.height }
}
