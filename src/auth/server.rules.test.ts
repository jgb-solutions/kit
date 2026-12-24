/**
 * What the account functions promise, whatever Better Auth, the app or the counter does: Better Auth's no is a code, anything else that
 * breaks comes out as the very same error, and nobody who isn't signed in, or who tried too often, gets to the change itself.
 */
import { expect, test } from 'bun:test'
import { APIError } from 'better-auth/api'
import * as fc from 'fast-check'
import { defineRoles } from './rules'
import { AUTH_SERVER_CODES, type AuthApi, authServer } from './server'

const { roleOf, canOpenAdmin } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
type Role = 'user' | 'admin'
const PEOPLE = {
  nobody: null,
  user: { role: 'user', banned: false },
  suspended: { role: 'admin', banned: true },
  admin: { role: 'admin', banned: false },
} as const
type Does = 'works' | 'says no' | 'breaks' | 'breaks at once'

type World = {
  who: keyof typeof PEOPLE
  changes: Does
  reads: Does
  counter: 'allows' | 'refuses' | 'breaks'
  password: boolean
  old: boolean
}

function site({ who, changes, reads, counter, password, old }: World) {
  const broken = [new Error('disk full'), { odd: true }, 'text'].map((error) => ({ error }))
  const thrown = new Set<unknown>()
  const changed: string[] = []
  const breaks = (at: number) => {
    const { error } = broken[at % broken.length] ?? { error: null }
    thrown.add(error)
    return error
  }
  const call =
    <T>(does: Does, value: T, note?: string) =>
    (): Promise<T> => {
      if (note) changed.push(note)
      if (does === 'breaks at once') throw breaks(1)
      return (async () => {
        if (does === 'breaks') throw breaks(0)
        if (does === 'says no') throw new APIError('FORBIDDEN', { code: 'NOPE', message: 'no' })
        return value
      })()
    }
  const person = PEOPLE[who]
  const user = person && { id: 'me', name: 'Ana', username: 'ana', email: 'ana@example.com', ...person }
  const session = user && { user, session: { createdAt: new Date(Date.now() - (old ? 3_600_000 : 1000)) } }
  // Better Auth never says no here, and a session that can't be read is another test
  const getSession = async () => session
  const api: AuthApi<Role> = {
    getSession,
    signInEmail: call(changes, {}, 'signInEmail'),
    signInUsername: call(changes, {}, 'signInUsername'),
    signUpEmail: call(changes, {}, 'signUpEmail'),
    signOut: call(changes, {}, 'signOut'),
    changePassword: call(changes, {}, 'changePassword'),
    setPassword: call(changes, {}, 'setPassword'),
    listPasskeys: call(reads, [{ id: 'p', createdAt: new Date(0) }]),
    deletePasskey: call(changes, {}, 'deletePasskey'),
    listUserAccounts: call(reads, password ? [{ providerId: 'credential' }] : [{ providerId: 'google' }]),
    signInSocial: call(changes, { url: 'https://accounts.example' }, 'signInSocial'),
    linkSocialAccount: call(changes, { url: 'https://accounts.example' }, 'linkSocialAccount'),
    deleteUser: call(changes, {}, 'deleteUser'),
    isUsernameAvailable: call(reads, { available: true }),
    updateUser: call(changes, {}, 'updateUser'),
    listUsers: call(reads, { users: [], total: 0 }),
    setRole: call(changes, {}, 'setRole'),
    banUser: call(changes, {}, 'banUser'),
    unbanUser: call(changes, {}, 'unbanUser'),
    setUserPassword: call(changes, {}, 'setUserPassword'),
    revokeUserSessions: call(changes, {}, 'revokeUserSessions'),
  }
  const accounts = authServer({
    auth: () => ({ api, options: {} }),
    headers: () => new Headers({ 'x-forwarded-for': '198.51.100.7' }),
    roleOf,
    canOpenAdmin,
    rateLimit: {
      storage: {
        consume: async () => {
          if (counter === 'breaks') throw breaks(2)
          return { allowed: counter === 'allows', retryAfter: counter === 'allows' ? null : 42 }
        },
      },
    },
  })
  return { accounts, thrown, changed }
}
type Accounts = ReturnType<typeof site>['accounts']

/** Each change: who may make it, and whether it is counted. */
const ACTIONS: Record<string, { run: (accounts: Accounts) => Promise<unknown>; needs?: 'person' | 'admin'; counted: boolean }> = {
  signIn: { run: (a) => a.signIn({ login: 'ana', password: 'x' }), counted: true },
  signInByAddress: { run: (a) => a.signIn({ login: 'ana@example.com', password: 'x' }), counted: true },
  signUp: { run: (a) => a.signUp({ username: 'ana', password: 'x' }), counted: true },
  signOut: { run: (a) => a.signOut(), counted: false },
  googleStartUrl: { run: (a) => a.googleStartUrl({ home: '/', signInPath: '/sign-in' }), counted: true },
  googleLinkUrl: { run: (a) => a.googleLinkUrl({ accountPath: '/account' }), needs: 'person', counted: true },
  changePassword: { run: (a) => a.changePassword({ currentPassword: 'x', newPassword: 'y' }), needs: 'person', counted: true },
  setFirstPassword: { run: (a) => a.setFirstPassword({ newPassword: 'y' }), needs: 'person', counted: true },
  changeUsername: { run: (a) => a.changeUsername({ username: 'ana.k' }), needs: 'person', counted: true },
  deleteOwnAccount: { run: (a) => a.deleteOwnAccount({ password: 'x' }), needs: 'person', counted: true },
  deleteWithoutPassword: { run: (a) => a.deleteOwnAccount({}), needs: 'person', counted: true },
  setRole: { run: (a) => a.admin.setRole({ userId: 'other', role: 'admin' }), needs: 'admin', counted: false },
  ban: { run: (a) => a.admin.ban({ userId: 'other' }), needs: 'admin', counted: false },
  unban: { run: (a) => a.admin.unban({ userId: 'other' }), needs: 'admin', counted: false },
  resetPassword: { run: (a) => a.admin.resetPassword({ userId: 'other' }), needs: 'admin', counted: false },
}

const does = fc.constantFrom<Does>('works', 'says no', 'breaks', 'breaks at once')
const world = fc.record({
  who: fc.constantFrom('nobody', 'user', 'suspended', 'admin'),
  changes: does,
  reads: does,
  counter: fc.constantFrom('allows', 'allows', 'refuses', 'breaks'),
  password: fc.boolean(),
  old: fc.boolean(),
})

test('a code, or the same error; and no change by somebody who may not, or tried too often', async () => {
  await fc.assert(
    fc.asyncProperty(world, fc.constantFrom(...Object.keys(ACTIONS)), async (given, name) => {
      const action = ACTIONS[name]
      if (!action) throw new Error(name)
      const { accounts, thrown, changed } = site(given)
      const got = await action.run(accounts).then(
        (value) => ({ value, error: undefined }),
        (error: unknown) => ({ value: null, error }),
      )
      const allowed = !action.needs || given.who === 'admin' || (action.needs === 'person' && given.who === 'user')
      if (!allowed) {
        expect(got).toEqual({ value: { ok: false, code: AUTH_SERVER_CODES.unauthorized }, error: undefined })
        expect(changed).toEqual([])
        return
      }
      if (action.counted && given.counter !== 'allows') {
        expect(changed).toEqual([])
        if (given.counter === 'refuses') expect(got.value).toEqual({ ok: false, code: AUTH_SERVER_CODES.tooManyRequests, retryAfter: 42 })
      }
      if (got.value === null) {
        // Something broke, and this is that very thing
        expect([...thrown].some((error) => error === got.error) || got.error instanceof APIError).toBe(true)
        // Better Auth's no comes out as an error only from a question the module asks itself
        if (got.error instanceof APIError)
          expect({ name, reads: given.reads }).toEqual({ name: expect.stringMatching(/^delete/), reads: 'says no' })
      } else if (changed.length > 0) {
        if (given.changes === 'works') expect(got.value).toMatchObject({ ok: true })
        else expect({ changes: given.changes, value: got.value }).toEqual({ changes: 'says no', value: { ok: false, code: 'NOPE' } })
      } else expect(got.value).toMatchObject({ ok: false })
    }),
    { numRuns: 2000 },
  )
})

test('an admin never acts on their own account', async () => {
  for (const run of [
    (a: Accounts) => a.admin.setRole({ userId: 'me', role: 'user' }),
    (a: Accounts) => a.admin.ban({ userId: 'me' }),
    (a: Accounts) => a.admin.unban({ userId: 'me' }),
    (a: Accounts) => a.admin.resetPassword({ userId: 'me' }),
  ]) {
    const { accounts, changed } = site({ who: 'admin', changes: 'works', reads: 'works', counter: 'allows', password: true, old: false })
    expect(await run(accounts)).toEqual({ ok: false, code: AUTH_SERVER_CODES.self })
    expect(changed).toEqual([])
  }
})

test('without a password, an account is deleted only right after a sign-in', async () => {
  for (const old of [false, true]) {
    const { accounts, changed } = site({ who: 'user', changes: 'works', reads: 'works', counter: 'allows', password: false, old })
    expect(await accounts.deleteOwnAccount({ password: 'anything' })).toEqual(
      old ? { ok: false, code: AUTH_SERVER_CODES.reauthRequired } : { ok: true },
    )
    expect(changed).toEqual(old ? [] : ['deleteUser'])
  }
})
