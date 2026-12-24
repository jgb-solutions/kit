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

/** A client that runs the script itself, as Redis would, the way Bun's or ioredis's takes it. */
function scripted(shape: 'send' | 'call') {
  const redis = fakeRedis()
  const sent: string[][] = []
  const evaluate = async (args: string[]) => {
    sent.push(args)
    const [, , key = '', seconds = ''] = args
    const count = await redis.incr(key)
    if (!redis.expiries.has(key)) await redis.expire(key, Number(seconds))
    return count
  }
  const two = { incr: () => Promise.reject(new Error('two steps')), expire: () => Promise.reject(new Error('two steps')) }
  const client =
    shape === 'send'
      ? { ...two, send: (_command: string, args: string[]) => evaluate(args) }
      : { ...two, call: (_command: string, ...args: string[]) => evaluate(args) }
  return { client, sent, expiries: redis.expiries }
}

describe('redisCounterStore, in one step', () => {
  test.each(['send', 'call'] as const)('with a client that has %s', async (shape) => {
    const { client, sent, expiries } = scripted(shape)
    const store = redisCounterStore(client, 'app:')
    expect([await store.incr('a', 60), await store.incr('a', 60)]).toEqual([1, 2])
    expect(sent[0]).toEqual([expect.stringContaining("redis.call('INCR', KEYS[1])"), '1', 'app:a', '60'])
    expect(expiries.get('app:a')).toBe(60)
  })

  test('an expiry is whole seconds, one at least', async () => {
    const { client, sent } = scripted('send')
    const store = redisCounterStore(client)
    for (const seconds of [0.2, 0, 59.1]) await store.incr('a', seconds)
    expect(sent.map((args) => args[3])).toEqual(['1', '1', '60'])
  })

  test('an answer that is no count is an error', async () => {
    const store = redisCounterStore({ ...fakeRedis(), send: async () => null })
    await expect(store.incr('a', 60)).rejects.toThrow(/not a count/)
  })
})

describe('a store that fails', () => {
  const never = () => new Promise<never>(() => {})
  const down = new Error('down')
  const thrown = () => {
    throw down
  }

  test('redisCounterStore throws what the client threw, as it came', async () => {
    for (const send of [() => Promise.reject(down), thrown]) {
      const store = redisCounterStore({ ...fakeRedis(), send })
      expect(await store.incr('a', 60).catch((error: unknown) => error)).toBe(down)
    }
  })

  test('evalWithFallback lets the call through, also when the client throws at once; a new answer each time', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const [one, two] = [await evalWithFallback(thrown, 'my limit'), await evalWithFallback(thrown)]
    expect(one).toEqual([1, 0, 0])
    expect(one).not.toBe(two)
    expect(warn.mock.calls[0]).toEqual(['my limit: store unavailable, letting the call through', down])
    warn.mockRestore()
  })

  test('one that never answers is waited for two seconds; an error after that is nobody’s', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const late = () => Bun.sleep(2100).then(() => Promise.reject(down))
    const start = performance.now()
    const answers = await Promise.all([
      redisCounterStore({ ...fakeRedis(), send: never })
        .incr('a', 60)
        .catch((error: unknown) => error),
      redisCounterStore({ incr: never, expire: never })
        .incr('a', 60)
        .catch((error: unknown) => error),
      evalWithFallback(late),
    ])
    const took = performance.now() - start
    expect(answers).toEqual([new Error('no answer in time'), new Error('no answer in time'), [1, 0, 0]])
    expect(took).toBeGreaterThan(1900)
    expect(took).toBeLessThan(3000)
    await Bun.sleep(300)
    warn.mockRestore()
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
