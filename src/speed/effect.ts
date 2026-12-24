/**
 * kit/speed/effect: Speed's social cards for a server written with Effect. kit/speed runs these same calls and answers with promises.
 * One deadline, no second try, and a circuit breaker per client: make the client once.
 */
import { Effect, Redacted } from 'effect'
import type { CardFallback, GetCardInput, SocialCard } from './cards'
import { makeCards } from './cards-effect'
import type { SpeedImage } from './fallback'
import type { SpeedProblem } from './guard'
import { checked, type SpeedSettings } from './settings-effect'
import type { SpeedClientOptions } from './transport'

export { CARD_SIZES, type CardFallback, type CardLocale, type CardShape, type GetCardInput, type SocialCard } from './cards'
export { SpeedError, type SpeedErrorCode } from './errors'
export { CircuitBreaker, FALLBACK_TTL_SECONDS, type SpeedImage } from './fallback'
export { SpeedFailed, SpeedNotConfigured, type SpeedProblem, SpeedSkipped, SpeedTimedOut } from './guard'
export { SpeedMisconfigured } from './settings-effect'

export type SocialCardsOptions = Omit<SpeedClientOptions, 'token'> & {
  /** The app's key (`SPEED_TOKEN`). Unset, every call fails with SpeedNotConfigured at once. */
  token?: Redacted.Redacted<string> | undefined
}

export type SocialCards = {
  /** The card for this input, drawn first if Speed doesn't have it yet. */
  readonly getCard: (input: GetCardInput) => Effect.Effect<SocialCard, SpeedProblem>
  /** The card, or `fallback`: it can't fail. Check `fromSpeed` before caching it. */
  readonly getCardOr: (input: GetCardInput, fallback: CardFallback) => Effect.Effect<SpeedImage>
}

/** Checks the settings and makes the client. */
export const makeSocialCards = (options: SocialCardsOptions = {}): SpeedSettings<SocialCards> =>
  checked(options.token, (token) => {
    const { getCard, getCardOr } = makeCards({ ...options, token })
    return { getCard, getCardOr }
  })
