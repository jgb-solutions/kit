import { AsyncLocalStorage } from 'node:async_hooks'
import { expect, test } from 'bun:test'
import { Effect } from 'effect'
import { Refused, run } from './run'

test('a refusal is thrown as its answer, and what broke as it came', async () => {
  const code = 'NOT_THIS'
  await expect(run(new Refused({ code, status: 'FORBIDDEN' }))).rejects.toMatchObject({ statusCode: 403, body: { code } })
  const broken = new Error('disk full')
  expect(await run(Effect.promise(() => Promise.reject(broken))).catch((error: unknown) => error)).toBe(broken)
})

/** Better Auth keeps a request's transaction and its sign-in state in AsyncLocalStorage: one request must never see another's. */
test('each request keeps its own AsyncLocalStorage, many at once, also across Effect’s own pauses', async () => {
  const storage = new AsyncLocalStorage<number>()
  const request = Effect.fnUntraced(function* (id: number) {
    for (let i = 0; i < 40; i++) {
      yield* Effect.promise(() => Bun.sleep(Math.random() * 2))
      expect(storage.getStore()).toBe(id)
      // More steps than a fiber may do without a pause
      if (i % 10 === 0) for (let j = 0; j < 3000; j++) yield* Effect.sync(() => {})
      yield* Effect.yieldNow
      expect(yield* Effect.promise(async () => storage.getStore())).toBe(id)
    }
  })
  await Promise.all(Array.from({ length: 50 }, (_, id) => storage.run(id, () => run(request(id)))))
})
