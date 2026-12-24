/**
 * Speed: the clients for JGB Solutions' Speed service, one per feature, called from an app's server.
 *
 * Every feature has the same failover: `…Or` calls return the app's own image (or a colour) when Speed
 * is slow, failing or not set up yet, never throw and never wait past the deadline (1.5 s, no retries).
 * A circuit breaker per client skips Speed for 30 s after 3 failures in 30 s, so a down Speed costs
 * page views nothing.
 *
 * Social cards: share images (og:image, twitter:image, pins, stories) for pages without one of their own.
 *
 *   import { createSocialCardsClient } from '@jgb-solutions/kit/speed'
 *   const cards = createSocialCardsClient({ url: env.SPEED_URL, token: env.SPEED_TOKEN })
 *   const image = await cards.getCardOr({ locale: 'en', page: { title: 'Animals' } }, { url: 'https://example.com/og.png' })
 *
 * Needs @connectrpc/connect, @connectrpc/connect-web, @bufbuild/protobuf and effect (optional peers). See docs/speed.md.
 */
export { SpeedError, type SpeedErrorCode } from './speed/errors'
export {
  withFallback,
  colorImage,
  CircuitBreaker,
  FALLBACK_TTL_SECONDS,
  type SpeedImage,
  type Fallback,
  type FallbackReason,
  type OnFallback,
  type CircuitBreakerOptions,
  type WithFallbackOptions,
} from './speed/fallback'
export { DEFAULT_TIMEOUT_MS, type SpeedClientOptions } from './speed/transport'
export {
  createSocialCardsClient,
  CARD_SIZES,
  type CardLocale,
  type CardShape,
  type CardFallback,
  type EmojiCardInput,
  type PageCardInput,
  type GetCardInput,
  type SocialCard,
  type SocialCardsClient,
} from './speed/social-cards'
