import { describe, expect, mock, spyOn, test } from 'bun:test'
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

const SCRIPT = `local count = redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count`

/** Clients the way Bun's and ioredis's are: classes, whose methods need their `this`. They answer `answer`, whatever they're sent. */
class Sends {
  sent: unknown[] = []
  constructor(readonly answer: unknown) {}
  incr = () => Promise.reject(new Error('two steps'))
  expire = () => Promise.reject(new Error('two steps'))
  async send(command: string, args: string[]) {
    this.sent.push([command, ...args])
    return this.answer
  }
}
class Calls {
  sent: unknown[] = []
  constructor(readonly answer: unknown) {}
  incr = () => Promise.reject(new Error('two steps'))
  expire = () => Promise.reject(new Error('two steps'))
  async call(command: string, ...args: string[]) {
    this.sent.push([command, ...args])
    return this.answer
  }
}

/** The script itself was tried on Redis 8 and Dragonfly 2.2 (0.9.0-beta.36): try it there again when it changes. */
describe('redisCounterStore, in one step', () => {
  test.each([Sends, Calls])('%p gets the script, the key and the expiry, and its answer is the count', async (Client) => {
    const client = new Client(7)
    expect(await redisCounterStore(client, 'app:').incr('a', 60)).toBe(7)
    expect(client.sent).toEqual([['eval', SCRIPT, '1', 'app:a', '60']])
  })

  test('an expiry is whole seconds, between one and a year of them; without a number, nothing is counted', async () => {
    const client = new Sends(1)
    const store = redisCounterStore(client)
    for (const seconds of [0.2, 0, -5, 59.1, 1e21, Infinity]) await store.incr('a', seconds)
    expect(client.sent.map((sent) => (Array.isArray(sent) ? sent[4] : sent))).toEqual(['1', '1', '1', '60', '31536000', '31536000'])
    await expect(store.incr('a', NaN)).rejects.toThrow(RangeError)
    expect(client.sent).toHaveLength(6)
    const redis = fakeRedis()
    await redisCounterStore(redis).incr('a', 59.1)
    expect(redis.expiries.get('a')).toBe(60)
  })

  test('a count given as text or a bigint is one; anything else is an error', async () => {
    for (const answer of ['12', 12n]) expect(await redisCounterStore(new Calls(answer)).incr('a', 60)).toBe(12)
    for (const answer of [null, undefined, '', 'OK', [1]])
      await expect(redisCounterStore(new Calls(answer)).incr('a', 60)).rejects.toThrow(/not a count/)
    const expire = mock(async () => 1)
    expect(await redisCounterStore({ incr: async () => JSON.parse('"1"'), expire }).incr('a', 60)).toBe(1)
    expect(expire).toHaveBeenCalledWith('a', 60)
  })
})

describe('a store that fails', () => {
  const never = () => new Promise<never>(() => {})
  /** As ioredis makes them: the failed command is on the error. */
  const down = Object.assign(new Error('down'), { code: 'NOAUTH', command: { name: 'auth', args: ['a password'] } })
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
    expect(warn.mock.calls[0]).toEqual(['my limit: store unavailable, letting the call through', 'Error (NOAUTH): down'])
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
    expect(took).toBeGreaterThan(1990)
    expect(took).toBeLessThan(2400)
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
