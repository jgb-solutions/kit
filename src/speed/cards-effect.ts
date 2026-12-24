/** Speed's social cards, once, for both ways in: kit/speed's promises and kit/speed/effect. */
import { createClient } from '@connectrpc/connect'
import { Effect, Exit } from 'effect'
import { type CardFallback, type GetCardInput, sizedFallback, type SocialCard, toCard, toRequest } from './cards'
import { fallbackImage, ofInput, type SpeedImage } from './fallback'
import { SocialCardService } from './gen/speed/socialcards/v1/social_cards_pb.js'
import { count, failedWith, guarded, notConfigured, type SpeedProblem } from './guard'
import { connect, type SpeedClientOptions, toSpeedError } from './transport'

export type Cards = {
  /** The card, past the breaker: a caller that asks for a card alone hears why it can't have it. */
  ask: (input: GetCardInput) => Effect.Effect<SocialCard, SpeedProblem>
  /** Whether `ask` would reach Speed. */
  ready: (input: GetCardInput) => boolean
  getCard: (input: GetCardInput) => Effect.Effect<SocialCard, SpeedProblem>
  getCardOr: (input: GetCardInput, fallback: CardFallback) => Effect.Effect<SpeedImage>
  standIn: (input: GetCardInput, fallback: CardFallback) => SpeedImage
}

export function makeCards(options: SpeedClientOptions): Cards {
  const { transport, timeoutMs, breaker, onFallback } = connect(options)
  const client = transport ? createClient(SocialCardService, transport) : null

  /** Wrong input is said before anything else, and tells the breaker nothing: Speed never saw it. */
  const checked = (input: GetCardInput) => Effect.try({ try: () => toRequest(input), catch: (error) => failedWith(toSpeedError(error)) })

  const call = (input: GetCardInput, through: typeof breaker | undefined): Effect.Effect<SocialCard, SpeedProblem> => {
    if (!client) return Effect.fail(notConfigured())
    const send = (request: ReturnType<typeof toRequest>) => async (signal: AbortSignal) => {
      try {
        return toCard(await client.getCard(request, { signal }))
      } catch (error) {
        throw toSpeedError(error)
      }
    }
    return Effect.flatMap(checked(input), (request) => guarded(send(request), { timeoutMs, breaker: through, verdict: ofInput }))
  }
  const standIn: Cards['standIn'] = (input, fallback) => fallbackImage(sizedFallback(input, fallback))

  return {
    ask: (input) => Effect.andThen(checked(input), call(input, undefined)),
    ready: (input) => client !== null && Exit.isSuccess(Effect.runSyncExit(checked(input))),
    getCard: (input) => call(input, breaker),
    getCardOr: (input, fallback) =>
      call(input, breaker).pipe(
        Effect.map(({ url, width, height }): SpeedImage => ({ url, width, height, fromSpeed: true })),
        Effect.catch((problem) =>
          Effect.sync(() => {
            count({ onFallback }, problem)
            return standIn(input, fallback)
          }),
        ),
      ),
    standIn,
  }
}
