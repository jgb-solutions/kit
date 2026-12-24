/**
 * Rate-limit counters in Redis or a compatible store, for Better Auth (`counterRateLimit`) and oRPC's limiter.
 * No client library: pass the app's own client (Bun's `RedisClient`, ioredis…). For servers only.
 *
 *   import { redisCounterStore } from '@jgb-solutions/kit/auth/redis'
 *   rateLimit: { customStorage: counterRateLimit(() => redisCounterStore(redis, 'myapp:')) }
 *
 * Needs `effect` (an optional peer dependency of the kit).
 */
import { Cause, Duration, Effect, Exit } from 'effect'
import type { CounterStore } from '../auth'
import { why } from './why'

/** How long a call waits for the store. */
const STORE_TIMEOUT = Duration.seconds(2)

/**
 * What a counter store needs of a client. Bun's `RedisClient` (`send`) and ioredis (`call`) can run a script, so a count and its
 * expiry are one step: the store's user must be allowed to run EVAL. Another client does them one after the other.
 */
export type RedisCounterClient = {
  incr(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<unknown>
  /** Any command, as Bun's client takes it. */
  send?(command: string, args: string[]): Promise<unknown>
  /** Any command, as ioredis takes it. */
  call?(command: string, ...args: string[]): Promise<unknown>
}

/** One attempt. A key without an expiry gets one: a new key, or one an older version left behind. */
const COUNT = `local count = redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count`

/** The call's answer, or its own error; after two seconds, an error that says so. The call itself can't be taken back. */
const inTime = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({ try: async () => call(), catch: (error) => ({ error }) }).pipe(
    Effect.timeoutOrElse({ duration: STORE_TIMEOUT, orElse: () => Effect.fail({ error: new Error('no answer in time') }) }),
  )

/** The longest expiry given, a year: the stores refuse or shorten very long ones, each its own way. */
const LONGEST = 365 * 24 * 60 * 60

/** A client may be set to give numbers as text or as a bigint. */
function asCount(value: unknown): number {
  const count = typeof value === 'bigint' || (typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : value
  if (typeof count !== 'number') throw new Error(`the store answered ${typeof value}, not a count`)
  return count
}

async function count(client: RedisCounterClient, key: string, ttlSeconds: number): Promise<number> {
  if (Number.isNaN(ttlSeconds)) throw new RangeError('a counter needs an expiry in seconds')
  // Whole seconds: Redis refuses others, and the attempt would be counted all the same.
  const seconds = Math.min(LONGEST, Math.max(1, Math.ceil(ttlSeconds)))
  // Small letters: older versions of ioredis find the key, for its `keyPrefix` and clusters, by the command as they know it.
  if (client.send) return asCount(await client.send('eval', [COUNT, '1', key, String(seconds)]))
  if (client.call) return asCount(await client.call('eval', COUNT, '1', key, String(seconds)))
  const value = asCount(await client.incr(key))
  if (value === 1) await client.expire(key, seconds)
  return value
}

/**
 * A counter store on Redis or a compatible store: each attempt adds one, and a new key gets its expiry in the same step. `prefix`
 * keeps one app's keys apart from another's on a shared server. When the store fails, or takes more than two seconds, `incr`
 * throws: `counterRateLimit` then counts in memory.
 */
export function redisCounterStore(client: RedisCounterClient, prefix = ''): CounterStore {
  return {
    async incr(key, ttlSeconds) {
      const exit = await Effect.runPromiseExit(
        inTime(() => count(client, `${prefix}${key}`, ttlSeconds)).pipe(
          // What the client threw is thrown on as it came.
          Effect.catch(({ error }) => Effect.die(error)),
        ),
      )
      if (Exit.isSuccess(exit)) return exit.value
      throw Cause.squash(exit.cause)
    },
  }
}

/**
 * What oRPC's Redis limiter script answers when the store can't be reached: `[success, used, ttl]`
 * with success 1, so the call goes through and nothing is counted. From oRPC 2.0.0-beta.53, `[0, 0]`
 * (the older two-number reply) reads as *rejected*, and every call was refused.
 */
export const RATE_LIMIT_SCRIPT_FALLBACK = [1, 0, 0] as const

/**
 * Runs a limiter's Redis script, answering {@link RATE_LIMIT_SCRIPT_FALLBACK} (and logging) when
 * the store fails or takes more than two seconds, so the site keeps working while the cache is away:
 * those calls go through without being counted. For a `BaseRedisRateLimiter` subclass:
 *
 *   protected evalScript(script: string, keys: string[], args: string[]) {
 *     return evalWithFallback(() => redis.send('EVAL', [script, String(keys.length), ...keys, ...args]))
 *   }
 */
export async function evalWithFallback(run: () => Promise<unknown>, label = 'rate limit'): Promise<unknown> {
  return Effect.runPromise(
    inTime(run).pipe(
      Effect.catch(({ error }) =>
        Effect.sync((): unknown => {
          console.warn(`${label}: store unavailable, letting the call through`, why(error))
          return [...RATE_LIMIT_SCRIPT_FALLBACK]
        }),
      ),
    ),
  )
}
