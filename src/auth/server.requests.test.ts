/**
 * An app reads `headers()` from the request it is in (AsyncLocalStorage), and Effect runs steps by its own schedule. Thousands of
 * requests at once, each with its own person: none may ever see another's. An Effect update that changes this has to fail here.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { expect, test } from 'bun:test'
import { Effect } from 'effect'
import { settle } from './run'
import { type AuthApi, authServer } from './server'

type Role = 'user'
type Asked = { headers: Headers }

const request = new AsyncLocalStorage<string>()
const nap = () => new Promise<void>((go) => (Math.random() < 0.3 ? queueMicrotask(go) : setTimeout(go, Math.random() * 4)))

function site() {
  const mixedUp: string[] = []
  let asked = 0
  /** What Better Auth is asked with has to be the headers of the request it is asked in, before and after a wait. */
  const whoAsks = async ({ headers }: Asked) => {
    const who = headers.get('who') ?? 'nobody'
    const check = () => {
      asked += 1
      if (who !== request.getStore()) mixedUp.push(`${who} in the request of ${request.getStore()}`)
    }
    check()
    await nap()
    check()
    return who
  }
  const answer =
    <T>(value: T) =>
    async (input: Asked) => {
      await whoAsks(input)
      return value
    }
  const url = { url: 'https://accounts.example' }
  const api: AuthApi<Role> = {
    getSession: async (input) => {
      const id = await whoAsks(input)
      return { user: { id, name: id, username: id, email: `${id}@example.com`, role: 'user' }, session: { createdAt: new Date() } }
    },
    signInEmail: answer({}),
    signInUsername: answer({}),
    signUpEmail: answer({}),
    signOut: answer({}),
    changePassword: answer({}),
    setPassword: answer({}),
    listPasskeys: answer([]),
    deletePasskey: answer({}),
    listUserAccounts: answer([{ providerId: 'credential' }]),
    signInSocial: answer(url),
    linkSocialAccount: answer(url),
    deleteUser: answer({}),
    isUsernameAvailable: answer({ available: true }),
    updateUser: answer({}),
    listUsers: answer({ users: [], total: 0 }),
    setRole: answer({}),
    banUser: answer({}),
    unbanUser: answer({}),
    setUserPassword: answer({}),
    revokeUserSessions: answer({}),
    recentPasskeySignIn: answer({ recent: true, until: new Date(0).toISOString() }),
    newPasswordByPasskey: answer({}),
  }
  const accounts = authServer<Role>({
    auth: async () => {
      await nap()
      return { api, options: {} }
    },
    headers: () => new Headers({ who: request.getStore() ?? 'nobody', 'x-forwarded-for': '203.0.113.1' }),
    roleOf: () => 'user',
    canOpenAdmin: () => true,
    rateLimit: {
      storage: {
        consume: async () => {
          await nap()
          return { allowed: true, retryAfter: null }
        },
      },
    },
  })
  return { accounts, mixedUp, asked: () => asked }
}

test('six thousand requests at once: each sees only its own headers', async () => {
  const { accounts, mixedUp, asked } = site()
  const work: (() => Promise<unknown>)[] = [
    () => accounts.changePassword({ currentPassword: 'a', newPassword: 'b' }),
    () => accounts.deleteOwnAccount({}),
    () => accounts.newPassword({ newPassword: 'b' }),
    () => accounts.googleLinkUrl({ accountPath: '/account' }),
    () => accounts.checkUsername({ username: 'ana.k' }),
    () => accounts.admin.ban({ userId: 'other' }),
    () => accounts.passkeys(),
  ]
  await Promise.all(
    Array.from({ length: 6000 }, (_, i) =>
      request.run(`person${i}`, async () => {
        expect((await accounts.viewer({ fresh: true }))?.id).toBe(`person${i}`)
        const got = await work[i % work.length]?.()
        expect(got).toEqual(i % work.length === 6 ? [] : expect.objectContaining({ ok: true }))
      }),
    ),
  )
  expect(mixedUp).toEqual([])
  expect(asked()).toBeGreaterThan(24_000)
})

test("also past the steps after which Effect's scheduler takes over", async () => {
  const mixedUp: string[] = []
  await Promise.all(
    Array.from({ length: 300 }, (_, i) =>
      request.run(`person${i}`, () =>
        settle(
          Effect.gen(function* () {
            for (let step = 0; step < 6000; step++)
              yield* Effect.sync(() => {
                if (request.getStore() !== `person${i}`) mixedUp.push(`person${i} in the request of ${request.getStore()}`)
              })
          }),
        ),
      ),
    ),
  )
  expect(mixedUp).toEqual([])
})
