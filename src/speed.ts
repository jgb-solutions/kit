/**
 * Speed: the clients for JGB Solutions' Speed service, one per feature, called from an app's server.
 *
 * Social cards: share images (og:image, twitter:image, pins, stories) for pages without an image of
 * their own. Speed draws each card once, stores it and answers with its public URL; the same input
 * always gives the same URL. A page never waits on Speed for long (a 1.5 s deadline, no retries), and
 * `socialCardOr` falls back to the app's own default card when Speed is slow or down.
 *
 *   import { createSocialCardsClient, socialCardOr } from '@jgb-solutions/kit/speed'
 *   const cards = createSocialCardsClient({ url: env.SPEED_URL, token: env.SPEED_TOKEN })
 *   const image = await socialCardOr('https://example.com/og.png', cards.getCard({ locale: 'en', page: { title: 'Animals' } }))
 *
 * Needs @connectrpc/connect, @connectrpc/connect-web and @bufbuild/protobuf (optional peers). See docs/speed.md.
 */
export {
  createSocialCardsClient,
  socialCardOr,
  SpeedError,
  DEFAULT_TIMEOUT_MS,
  type CardLocale,
  type CardShape,
  type EmojiCardInput,
  type PageCardInput,
  type GetCardInput,
  type SocialCard,
  type SocialCardsClient,
  type SpeedClientOptions,
  type SpeedErrorCode,
} from './speed/social-cards'
