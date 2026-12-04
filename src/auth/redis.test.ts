import { describe, expect, spyOn, test } from 'bun:test'
import { counterRateLimit } from '../auth'
import { evalWithFallback, RATE_LIMIT_SCRIPT_FALLBACK, redisCounterStore } from './redis'

/** An in-memory stand-in for Redis's INCR and EXPIRE. */
function fakeRedis() {
  const values = new Map<string, number>()
  const expiries = new Map<string, number>()
  return {
    values,
    expiries,
    async incr(key: string) {
      const value = (values.get(key) ?? 0) + 1
      values.set(key, value)
      return value
    },
    async expire(key: string, seconds: number) {
      expiries.set(key, seconds)
      return 1
    },
  }
}

describe('redisCounterStore', () => {
  test('counts per key with the prefix, and sets the expiry once, on the first count', async () => {
    const redis = fakeRedis()
    const store = redisCounterStore(redis, 'app:')
    expect(await store.incr('a', 60)).toBe(1)
    expect(await store.incr('a', 99)).toBe(2)
    expect(redis.values.get('app:a')).toBe(2)
    expect(redis.expiries.get('app:a')).toBe(60)
  })

  test('drives counterRateLimit: the attempt past the limit is refused', async () => {
    const store = redisCounterStore(fakeRedis())
    const limit = counterRateLimit(
      () => store,
      () => 0,
    )
    const rule = { window: 60, max: 2 }
    expect((await limit.consume('ip', rule)).allowed).toBe(true)
    expect((await limit.consume('ip', rule)).allowed).toBe(true)
    expect(await limit.consume('ip', rule)).toEqual({ allowed: false, retryAfter: 60 })
  })
})

describe('evalWithFallback', () => {
  test('passes the script answer through', async () => {
    expect(await evalWithFallback(async () => [0, 5, 30])).toEqual([0, 5, 30])
  })

  test('answers allowed, nothing counted, when the store fails (oRPC beta.53+ reads [0, 0] as refused)', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    expect(RATE_LIMIT_SCRIPT_FALLBACK).toEqual([1, 0, 0])
    expect(await evalWithFallback(async () => Promise.reject(new Error('down')))).toEqual([1, 0, 0])
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
