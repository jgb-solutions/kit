/**
 * Rate-limit counters in Redis or a compatible store, for Better Auth (`counterRateLimit`) and oRPC's limiter.
 * No client library: pass the app's own client (Bun's `RedisClient`, ioredis…).
 *
 *   import { redisCounterStore } from '@jgb-solutions/kit/auth/redis'
 *   rateLimit: { customStorage: counterRateLimit(() => redisCounterStore(redis, 'myapp:')) }
 */
import type { CounterStore } from '../auth'

/** The two commands a counter store needs; Bun's `RedisClient` and ioredis both have them. */
export type RedisCounterClient = {
  incr(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<unknown>
}

/**
 * A counter store on Redis or a compatible store: one INCR per attempt, and the key's expiry set when it is
 * new. `prefix` keeps one app's keys apart from another's on a shared server.
 */
export function redisCounterStore(client: RedisCounterClient, prefix = ''): CounterStore {
  return {
    async incr(key, ttlSeconds) {
      const name = `${prefix}${key}`
      const value = await client.incr(name)
      if (value === 1) await client.expire(name, ttlSeconds)
      return value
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
 * the store fails, so the site keeps working while the cache is away. For a `BaseRedisRateLimiter`
 * subclass:
 *
 *   protected evalScript(script: string, keys: string[], args: string[]) {
 *     return evalWithFallback(() => redis.send('EVAL', [script, String(keys.length), ...keys, ...args]))
 *   }
 */
export async function evalWithFallback(run: () => Promise<unknown>, label = 'rate limit'): Promise<unknown> {
  try {
    return await run()
  } catch (error) {
    console.warn(`${label}: store unavailable, letting the call through`, error)
    return [...RATE_LIMIT_SCRIPT_FALLBACK]
  }
}
