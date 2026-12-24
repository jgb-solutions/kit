import { type CardFallback, type GetCardInput, type SocialCard } from './cards'
import { makeCards } from './cards-effect'
import { SpeedError } from './errors'
import type { SpeedImage } from './fallback'
import { outcomeOf, reasonOf } from './guard'
import type { SpeedClientOptions } from './transport'

export {
  CARD_SIZES,
  type CardFallback,
  type CardLocale,
  type CardShape,
  type EmojiCardInput,
  type GetCardInput,
  type PageCardInput,
  type SocialCard,
} from './cards'

export type SocialCardsClient = {
  /** The card for this input, drawn first if Speed doesn't have it yet. Throws a SpeedError. */
  getCard(input: GetCardInput, options?: { signal?: AbortSignal }): Promise<SocialCard>
  /**
   * The card, or `fallback` when Speed is slow, failing, skipped by the circuit breaker or not set up.
   * Never throws, never waits past the client's deadline. Check `fromSpeed` before caching it.
   */
  getCardOr(input: GetCardInput, fallback: CardFallback): Promise<SpeedImage>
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
  const cards = makeCards(options)
  return {
    async getCard(input, options) {
      const outcome = await outcomeOf(cards.ask(input), cards.ready(input) ? options?.signal : undefined)
      if (outcome.ok) return outcome.value
      throw reasonOf(outcome.problem).error ?? new SpeedError('not_configured', outcome.problem.message)
    },
    async getCardOr(input, fallback) {
      const outcome = await outcomeOf(cards.getCardOr(input, fallback))
      // It has no way to fail but a fault of ours, and a page still gets its image
      return outcome.ok ? outcome.value : cards.standIn(input, fallback)
    },
  }
}
