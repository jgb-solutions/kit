import type { BetterAuthRateLimitStorage } from 'better-auth'
import { Duration, Effect } from 'effect'
import type { CounterStore } from '../auth'
import { why } from './why'

/** How long a sign-in waits for the counter store. */
const STORE_TIMEOUT = Duration.seconds(2)

type Count = Awaited<ReturnType<BetterAuthRateLimitStorage['consume']>>

/** One attempt counted in `store`, or by `fallback` when the store fails or takes too long. */
export function countIn(store: () => CounterStore, now: () => number, fallback: BetterAuthRateLimitStorage) {
  return Effect.fnUntraced(function* (key: string, rule: { window: number; max: number }): Effect.fn.Return<Count> {
    const windowMs = rule.window * 1000
    const slot = Math.floor(now() / windowMs)
    return yield* Effect.tryPromise({
      try: async () => store().incr(`auth-limit:${key}:${slot}`, rule.window),
      catch: (error) => ({ error }),
    }).pipe(
      Effect.timeoutOrElse({ duration: STORE_TIMEOUT, orElse: () => Effect.fail({ error: new Error('no answer in time') }) }),
      Effect.map((count): Count => {
        if (count <= rule.max) return { allowed: true, retryAfter: null }
        return { allowed: false, retryAfter: Math.max(1, Math.ceil(((slot + 1) * windowMs - now()) / 1000)) }
      }),
      Effect.catch(({ error }) => {
        console.warn('auth rate limit: store unavailable, counting in memory', why(error))
        return Effect.promise(async () => fallback.consume(key, rule))
      }),
    )
  })
}
