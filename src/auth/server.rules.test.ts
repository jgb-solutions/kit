/**
 * What the account functions promise, whatever Better Auth, the app or the counter does: Better Auth's no is a code, anything else that
 * breaks comes out as the very same error, and nobody who isn't signed in, or who tried too often, gets to the change itself.
 */
import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test'
import { APIError } from 'better-auth/api'
import * as fc from 'fast-check'
import { defineRoles } from './rules'
import { AUTH_SERVER_CODES, type AuthApi, authResult, authServer } from './server'

const { roleOf, canOpenAdmin } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
type Role = 'user' | 'admin'
const PEOPLE = {
  nobody: null,
  user: { role: 'user', banned: false },
  suspended: { role: 'admin', banned: true },
  admin: { role: 'admin', banned: false },
} as const
/** The clock stands still, so a session's age is exact. */
const NOW = 1_800_000_000_000
beforeAll(() => {
  setSystemTime(NOW)
})
afterAll(() => {
  setSystemTime()
})

type Does = 'works' | 'says no' | 'breaks' | 'breaks at once'

type World = {
  who: keyof typeof PEOPLE
  changes: Does
  reads: Does
  counter: 'allows' | 'refuses' | 'breaks'
  password: boolean
  /** How long ago they signed in, in ms. */
  age: number
  /** The one count that is over. */
  over?: string
}

function site({ who, changes, reads, counter, password, age, over }: World) {
  const broken = [new Error('disk full'), { odd: true }, 'text'].map((error) => ({ error }))
  const thrown = new Set<unknown>()
  const changed: string[] = []
  /** What Better Auth was sent, the counter's keys, and how each session was read. */
  const sent: Record<string, unknown> = {}
  const keys: string[] = []
  const reading: string[] = []
  const breaks = (at: number) => {
    const { error } = broken[at % broken.length] ?? { error: null }
    thrown.add(error)
    return error
  }
  const call =
    <T>(does: Does, value: T, note?: string) =>
    (input?: unknown): Promise<T> => {
      if (note) {
        changed.push(note)
        sent[note] = input
      }
      if (does === 'breaks at once') throw breaks(1)
      return (async () => {
        if (does === 'breaks') throw breaks(0)
        if (does === 'says no') throw new APIError('FORBIDDEN', { code: 'NOPE', message: 'no' })
        return value
      })()
    }
  const person = PEOPLE[who]
  const user = person && { id: 'me', name: 'Ana', username: 'ana', email: 'ana@example.com', ...person }
  const session = user && { user, session: { createdAt: new Date(NOW - age) } }
  // Better Auth never says no here, and a session that can't be read is another test
  const getSession: AuthApi<Role>['getSession'] = async ({ query }) => {
    reading.push(query?.disableCookieCache ? 'fresh' : 'cached')
    return session
  }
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
    recentPasskeySignIn: async () => ({ recent: false, code: 'PASSKEY_SIGN_IN_REQUIRED' }),
    newPasswordByPasskey: call(changes, {}, 'newPasswordByPasskey'),
    googleAddressConnect: call(changes, { redirect: '/' }, 'googleAddressConnect'),
    googleAddressNew: call(changes, { redirect: '/' }, 'googleAddressNew'),
  }
  const accounts = authServer({
    auth: () => ({ api, options: {} }),
    headers: () => new Headers({ 'x-forwarded-for': '198.51.100.7' }),
    roleOf,
    canOpenAdmin,
    rateLimit: {
      storage: {
        consume: async (key) => {
          keys.push(key)
          if (counter === 'breaks') throw breaks(2)
          const allowed = over ? !key.startsWith(over) : counter === 'allows'
          return { allowed, retryAfter: allowed ? null : 42 }
        },
      },
    },
  })
  return { accounts, thrown, changed, sent, keys, reading }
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
  newPassword: { run: (a) => a.newPassword({ newPassword: 'y' }), needs: 'person', counted: true },
  connectGoogleAddress: { run: (a) => a.connectGoogleAddress({ password: 'x' }), counted: true },
  newGoogleAddressAccount: { run: (a) => a.newGoogleAddressAccount(), counted: true },
  removePasskey: { run: (a) => a.removePasskey('p'), counted: false },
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
  age: fc.constantFrom(1000, 299_999, 300_000, 3_600_000),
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

const good = { changes: 'works', reads: 'works', counter: 'allows', password: true, age: 1000 } as const

test('an admin never acts on their own account', async () => {
  for (const run of [
    (a: Accounts) => a.admin.setRole({ userId: 'me', role: 'user' }),
    (a: Accounts) => a.admin.ban({ userId: 'me' }),
    (a: Accounts) => a.admin.unban({ userId: 'me' }),
    (a: Accounts) => a.admin.resetPassword({ userId: 'me' }),
  ]) {
    const { accounts, changed } = site({ ...good, who: 'admin' })
    expect(await run(accounts)).toEqual({ ok: false, code: AUTH_SERVER_CODES.self })
    expect(changed).toEqual([])
  }
})

test('without a password, an account is deleted only within 5 minutes of a sign-in, and what was typed is not passed on', async () => {
  for (const age of [299_999, 300_000]) {
    const { accounts, changed, sent } = site({ ...good, who: 'user', password: false, age })
    const soon = age < 300_000
    expect(await accounts.deleteOwnAccount({ password: 'anything' })).toEqual(
      soon ? { ok: true } : { ok: false, code: AUTH_SERVER_CODES.reauthRequired },
    )
    expect(changed).toEqual(soon ? ['deleteUser'] : [])
    if (soon) expect(sent.deleteUser).toEqual({ body: {}, headers: expect.anything() })
  }
})

test('with a password, an account is deleted only by giving it', async () => {
  const { accounts, changed } = site({ ...good, who: 'user' })
  expect(await accounts.deleteOwnAccount({})).toEqual({ ok: false, code: AUTH_SERVER_CODES.passwordRequired })
  expect(changed).toEqual([])
  expect(await accounts.deleteOwnAccount({ password: 'x' })).toEqual({ ok: true })
})

test("a change to one's own account counts on the address and on the account, and reads the session from the database", async () => {
  for (const name of ['changePassword', 'newPassword', 'setFirstPassword', 'changeUsername', 'deleteOwnAccount']) {
    const { accounts, keys, reading } = site({ ...good, who: 'user' })
    await ACTIONS[name]?.run(accounts)
    expect({ name, keys: keys.map((key) => key.split('|')[0]) }).toEqual({ name, keys: ['198.51.100.7', 'user:me'] })
    expect({ name, reading: [...new Set(reading)] }).toEqual({ name, reading: ['fresh'] })
  }
})

test('a name being checked and connecting Google count on the address and on the account too', async () => {
  for (const run of [
    (a: Accounts) => a.checkUsername({ username: 'ana.k' }),
    (a: Accounts) => a.googleLinkUrl({ accountPath: '/account' }),
  ]) {
    const { accounts, keys } = site({ ...good, who: 'user' })
    expect(await run(accounts)).toMatchObject({ ok: true })
    expect(keys.map((key) => key.split('|')[0])).toEqual(['198.51.100.7', 'user:me'])
  }
})

test('one count that is over is enough, whichever it is', async () => {
  for (const over of ['198.51.100.7', 'user:me']) {
    const { accounts, changed } = site({ ...good, who: 'user', over })
    expect(await accounts.changePassword({ currentPassword: 'x', newPassword: 'y' })).toEqual({
      ok: false,
      code: AUTH_SERVER_CODES.tooManyRequests,
      retryAfter: 42,
    })
    expect(changed).toEqual([])
  }
})

test('an admin is read from the database each time, and a reset password ends the sessions', async () => {
  const { accounts, changed, reading, sent } = site({ ...good, who: 'admin' })
  const reset = await accounts.admin.resetPassword({ userId: 'other' })
  expect(changed).toEqual(['setUserPassword', 'revokeUserSessions'])
  expect(sent.revokeUserSessions).toMatchObject({ body: { userId: 'other' } })
  expect(reset).toEqual({ ok: true, password: expect.stringMatching(/^[\w-]{24}$/) })
  await accounts.admin.viewer()
  await accounts.admin.listUsers({ page: 1, pageSize: 10 })
  expect([...new Set(reading)]).toEqual(['fresh'])
})

test('the list of accounts is for admins', async () => {
  for (const who of ['nobody', 'user', 'suspended'] as const)
    expect(await site({ ...good, who }).accounts.admin.listUsers({ page: 1, pageSize: 10 })).toEqual({
      ok: false,
      code: AUTH_SERVER_CODES.unauthorized,
    })
})

test('each answer is its own: what an app adds to one is not in the next', async () => {
  const { accounts } = site({ ...good, who: 'user' })
  Object.assign(await accounts.signOut(), { added: 'by the app' })
  expect(await accounts.signOut()).toEqual({ ok: true })
  Object.assign(await authResult(async () => {}), { added: 'by the app' })
  expect(await authResult(async () => {})).toEqual({ ok: true })
})
