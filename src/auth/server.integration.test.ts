/**
 * authServer with a real Better Auth on an in-memory bun:sqlite database: sign-up, sign-in, passwords,
 * deleting one's own account and the admin's user management, all answering codes.
 */
import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import type { BetterAuthRateLimitStorage } from 'better-auth'
import { authSettings, memoryRateLimit, standardAuthOptions } from '../auth'
import { defineRoles } from './rules'
import { AUTH_SERVER_CODES, type AuthServerRateLimit, authServer } from './server'

const SITE = 'http://localhost:3000'
const { roleOf, canOpenAdmin } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }
const PASSWORD = 'correct horse battery'
// Rate limits count in fixed windows on the clock; a frozen clock keeps a test's attempts in one window
// (slow password hashing could otherwise cross a window's edge and restart the count).
const frozenClock = () => 1_800_000_000_000

async function setup(
  rateLimit: AuthServerRateLimit = { storage: memoryRateLimit(frozenClock) },
  limits: 'e2e' | 'production-like' = 'e2e',
) {
  const db = new Database(':memory:')
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    // 'production-like': rate limits on, as in production (E2E=1 turns Better Auth's own off).
    settings: authSettings(limits === 'e2e' ? { E2E: '1' } : { BETTER_AUTH_SECRET: 'test-secret-'.padEnd(40, 'x') }),
    ...(limits === 'production-like' && rateLimit !== 'off' ? { rateLimitStorage: rateLimit.storage } : {}),
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set<string>(),
    usernameFallback: 'member',
    beforeDeleteUser: async () => {},
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  let current = new Headers({ origin: SITE })
  const accounts = authServer({ auth: async () => auth, headers: () => current, roleOf, canOpenAdmin, rateLimit })

  /** Signs in through the HTTP handler and makes its session cookie the "current request". */
  async function as(username: string, password = PASSWORD) {
    const response = await auth.handler(
      new Request(`${SITE}/api/auth/sign-in/username`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE },
        body: JSON.stringify({ username, password }),
      }),
    )
    const token = /better-auth\.session_token=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1]
    if (!token) throw new Error(`no session for ${username}`)
    current = new Headers({ origin: SITE, cookie: `better-auth.session_token=${token}` })
  }
  const anonymous = () => {
    current = new Headers({ origin: SITE })
  }
  /** The next calls come from this client address (Cloudflare's header, the standard preset's). */
  const from = (ip: string) => {
    current = new Headers({ origin: SITE, 'cf-connecting-ip': ip })
  }
  /** A request to Better Auth's own route, from `ip`. */
  const http = (path: string, body: unknown, ip: string) =>
    auth.handler(
      new Request(`${SITE}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE, 'cf-connecting-ip': ip },
        body: JSON.stringify(body),
      }),
    )
  return { db, accounts, as, anonymous, from, http }
}

describe('authServer', () => {
  test('sign-up and sign-in answer codes, and placeholder addresses never sign in', async () => {
    const { accounts, db } = await setup()
    expect(await accounts.signUp({ username: 'ana', password: PASSWORD })).toEqual({ ok: true })
    expect(await accounts.signUp({ username: 'ana', password: PASSWORD })).toEqual({ ok: false, code: 'USERNAME_IS_ALREADY_TAKEN' })
    expect(await accounts.signUp({ username: 'bo', password: PASSWORD, email: 'x@users.invalid' })).toEqual({
      ok: false,
      code: 'INVALID_EMAIL',
    })

    const placeholder = db.query<{ email: string }, []>("select email from user where username = 'ana'").get()?.email ?? ''
    expect(placeholder).toEndWith('@users.invalid')
    expect(await accounts.signIn({ login: placeholder, password: PASSWORD })).toEqual({ ok: false, code: AUTH_SERVER_CODES.invalidLogin })
    expect(await accounts.signIn({ login: 'ana', password: 'wrong password here' })).toMatchObject({ ok: false })
    expect(await accounts.signIn({ login: ' ana ', password: PASSWORD })).toEqual({ ok: true })

    expect(await accounts.signUp({ username: 'eve', password: PASSWORD, email: 'eve@example.com' })).toEqual({ ok: true })
    expect(await accounts.signIn({ login: 'eve@example.com', password: PASSWORD })).toEqual({ ok: true })
  })

  test("the viewer, sign-in methods, passwords, passkeys and deleting one's own account", async () => {
    const { accounts, as, anonymous } = await setup()
    await accounts.signUp({ username: 'ana', password: PASSWORD })
    expect(await accounts.viewer()).toBeNull()
    expect(await accounts.deleteOwnAccount({ password: PASSWORD })).toEqual({ ok: false, code: AUTH_SERVER_CODES.unauthorized })

    await as('ana')
    expect(await accounts.viewer()).toMatchObject({ username: 'ana', role: 'user', email: null })
    expect(await accounts.viewer({ fresh: true })).toMatchObject({ username: 'ana' })
    expect(await accounts.signInMethods()).toEqual({ password: true, google: false })
    expect(await accounts.passkeys()).toEqual([])
    expect(await accounts.googleLinkUrl({ accountPath: '/account' })).toMatchObject({ ok: false })

    expect(await accounts.changePassword({ currentPassword: 'not the password', newPassword: 'another long password' })).toMatchObject({
      ok: false,
    })
    expect(await accounts.changePassword({ currentPassword: PASSWORD, newPassword: 'another long password' })).toEqual({ ok: true })
    await as('ana', 'another long password')

    expect(await accounts.deleteOwnAccount({})).toEqual({ ok: false, code: AUTH_SERVER_CODES.passwordRequired })
    expect(await accounts.deleteOwnAccount({ password: 'another long password' })).toEqual({ ok: true })
    anonymous()
    expect(await accounts.signIn({ login: 'ana', password: 'another long password' })).toMatchObject({ ok: false })
  })

  test('an account without a password (made with Google) deletes itself only right after signing in', async () => {
    const { accounts, as, db, anonymous } = await setup()
    await accounts.signUp({ username: 'gil', password: PASSWORD })
    expect(await accounts.deleteOwnAccount({})).toEqual({ ok: false, code: AUTH_SERVER_CODES.unauthorized })
    await as('gil')
    // Google-only from here on: no password account row.
    db.run("delete from account where providerId = 'credential'")
    expect(await accounts.signInMethods()).toEqual({ password: false, google: false })
    db.run('update session set createdAt = ?', [Date.now() - 10 * 60_000])
    expect(await accounts.deleteOwnAccount({})).toEqual({ ok: false, code: AUTH_SERVER_CODES.reauthRequired })
    db.run('update session set createdAt = ?', [Date.now() - 60_000])
    expect(await accounts.deleteOwnAccount({})).toEqual({ ok: true })
    expect(db.query("select count(*) as n from user where username = 'gil'").get()).toEqual({ n: 0 })
    anonymous()
    expect(await accounts.deleteOwnAccount({ password: PASSWORD })).toEqual({ ok: false, code: AUTH_SERVER_CODES.unauthorized })
  })

  test("admin: list, roles, bans and password resets, never on the admin's own account", async () => {
    const { accounts, as, db } = await setup()
    await accounts.signUp({ username: 'boss', password: PASSWORD, email: 'boss@example.com' })
    await accounts.signUp({ username: 'ana', password: PASSWORD })
    const id = (username: string) => db.query<{ id: string }, [string]>('select id from user where username = ?').get(username)?.id ?? ''

    await as('ana')
    expect(await accounts.admin.viewer()).toBeNull()
    expect(await accounts.admin.listUsers({ page: 1, pageSize: 10 })).toEqual({ ok: false, code: AUTH_SERVER_CODES.unauthorized })
    expect(await accounts.admin.ban({ userId: id('boss') })).toEqual({ ok: false, code: AUTH_SERVER_CODES.unauthorized })

    db.run("update user set role = 'admin' where username = 'boss'")
    await as('boss')
    expect(await accounts.admin.viewer()).toMatchObject({ username: 'boss', role: 'admin' })

    const list = await accounts.admin.listUsers({ page: 1, pageSize: 10 })
    expect(list).toMatchObject({ ok: true, total: 2 })
    if (!list.ok) throw new Error('list failed')
    expect(list.users.map((user) => [user.username, user.email, user.role])).toEqual([
      ['ana', null, 'user'],
      ['boss', 'boss@example.com', 'admin'],
    ])
    expect(await accounts.admin.listUsers({ page: 1, pageSize: 10, search: 'boss@' })).toMatchObject({ total: 1 })

    expect(await accounts.admin.setRole({ userId: id('boss'), role: 'user' })).toEqual({ ok: false, code: AUTH_SERVER_CODES.self })
    expect(await accounts.admin.ban({ userId: id('boss') })).toEqual({ ok: false, code: AUTH_SERVER_CODES.self })
    expect(await accounts.admin.resetPassword({ userId: id('boss') })).toEqual({ ok: false, code: AUTH_SERVER_CODES.self })

    expect(await accounts.admin.ban({ userId: id('ana'), reason: 'spam' })).toEqual({ ok: true })
    expect(await accounts.signIn({ login: 'ana', password: PASSWORD })).toMatchObject({ ok: false, code: 'BANNED_USER' })
    expect(await accounts.admin.unban({ userId: id('ana') })).toEqual({ ok: true })

    const reset = await accounts.admin.resetPassword({ userId: id('ana') })
    if (!reset.ok) throw new Error(reset.code)
    expect(reset.password).toHaveLength(24)
    expect(await accounts.signIn({ login: 'ana', password: PASSWORD })).toMatchObject({ ok: false })
    expect(await accounts.signIn({ login: 'ana', password: reset.password })).toEqual({ ok: true })

    expect(await accounts.admin.setRole({ userId: id('ana'), role: 'admin' })).toEqual({ ok: true })
    // A suspended admin is out at once, whatever the cookie cache says.
    db.run("update user set banned = 1 where username = 'boss'")
    expect(await accounts.admin.viewer()).toBeNull()
  })
})

describe("the admin's search", () => {
  async function people() {
    const site = await setup()
    for (const name of ['boss', 'maria']) await site.accounts.signUp({ username: name, password: PASSWORD })
    /** `made` orders them: a later one is newer. */
    const add = (id: string, name: string, username: string, made: number) =>
      site.db.run(
        "insert into user (id, name, email, emailVerified, createdAt, updatedAt, username, displayUsername, role) values (?, ?, ?, 1, ?, ?, ?, ?, 'user')",
        [id, name, `${id}@example.com`, ...Array<string>(2).fill(new Date(Date.UTC(2030, 0, made)).toISOString()), username, username],
      )
    site.db.run("update user set role = 'admin' where username = 'boss'")
    await site.as('boss')
    const search = async (text: string, page = 1, pageSize = 20) => {
      const found = await site.accounts.admin.listUsers({ page, pageSize, search: text })
      if (!found.ok) throw new Error(found.code)
      return { total: found.total, users: found.users.map((user) => user.username) }
    }
    return { ...site, add, search }
  }

  test('finds a person by username: a Google account, and one that changed it', async () => {
    const { db, add, search } = await people()
    add('g1', 'Ana López', 'analopez', 1)
    db.run("update user set username = 'zoe99', displayUsername = 'Zoe99' where username = 'maria'")
    for (const text of ['zoe99', ' ZOE99 ', 'maria']) expect(await search(text)).toEqual({ total: 1, users: ['Zoe99'] })
    for (const text of ['analopez', 'Ana', 'ana lópez', 'g1@example']) expect(await search(text)).toEqual({ total: 1, users: ['analopez'] })
    expect(await search('nobody')).toEqual({ total: 0, users: [] })
  })

  test('a person found both ways is there once, and the pages hold everybody, newest first', async () => {
    const { add, search } = await people()
    const names = ['sam one', 'x', 'sam', 'y', 'Sam two', 'z', 'sam']
    names.forEach((name, i) => add(`s${i}`, name, i % 2 ? `sam${i}` : i === 0 ? 'first' : `sam.${i}`, i + 1))
    const all = ['sam.6', 'sam5', 'sam.4', 'sam3', 'sam.2', 'sam1', 'first']
    expect(await search('sam')).toEqual({ total: 7, users: all })
    const pages = [await search('sam', 1, 3), await search('sam', 2, 3), await search('sam', 3, 3), await search('sam', 4, 3)]
    expect(pages.map((page) => page.total)).toEqual([7, 7, 7, 7])
    expect(pages.map((page) => page.users)).toEqual([all.slice(0, 3), all.slice(3, 6), all.slice(6), []])
  })

  test('nobody but an admin searches', async () => {
    const { accounts, as } = await people()
    await as('maria')
    expect(await accounts.admin.listUsers({ page: 1, pageSize: 20, search: 'boss' })).toEqual({ ok: false, code: 'UNAUTHORIZED' })
  })
})

describe('authServer rate limits (Better Auth skips them on direct auth.api calls)', () => {
  const tooMany = { ok: false, code: AUTH_SERVER_CODES.tooManyRequests }

  test('the 31st sign-in with one login in 15 minutes is refused, from any address and through either door', async () => {
    const { accounts, from, http } = await setup(undefined, 'production-like')
    await accounts.signUp({ username: 'ana', password: PASSWORD, email: 'ana@example.com' })
    for (let i = 0; i < 30; i++) {
      from(`198.51.100.${i}`)
      // Half through /api/auth (another address each time), half through the server functions.
      if (i % 2)
        expect(
          await (await http('/sign-in/email', { email: 'ANA@Example.com', password: 'wrong password here' }, `203.0.113.${i}`)).json(),
        ).toMatchObject({ code: 'INVALID_EMAIL_OR_PASSWORD' })
      else expect(await accounts.signIn({ login: 'ana@example.com', password: 'wrong password here' })).toMatchObject({ ok: false })
    }
    from('192.0.2.1')
    expect(await accounts.signIn({ login: 'ana@example.com', password: PASSWORD })).toMatchObject({ ok: false, code: 'TOO_MANY_REQUESTS' })
    expect((await http('/sign-in/email', { email: 'ana@example.com', password: PASSWORD }, '192.0.2.2')).status).toBe(429)
    // The username is another login, with its own count.
    expect(await accounts.signIn({ login: 'ana', password: PASSWORD })).toEqual({ ok: true })
  })

  test('the 11th sign-in from one address is refused, whatever the account', async () => {
    const { accounts, from } = await setup()
    from('198.51.100.7')
    for (let i = 0; i < 10; i++) expect(await accounts.signIn({ login: `nobody${i}`, password: PASSWORD })).toMatchObject({ ok: false })
    expect(await accounts.signIn({ login: 'nobody99', password: PASSWORD })).toMatchObject(tooMany)
    from('198.51.100.8')
    expect(await accounts.signIn({ login: 'nobody99', password: PASSWORD })).toMatchObject({
      ok: false,
      code: 'INVALID_USERNAME_OR_PASSWORD',
    })
  })

  test('the 6th sign-up in an hour from one address is refused', async () => {
    const { accounts, from } = await setup()
    from('198.51.100.7')
    for (let i = 0; i < 5; i++) expect(await accounts.signUp({ username: `user${i}`, password: PASSWORD })).toEqual({ ok: true })
    expect(await accounts.signUp({ username: 'user5', password: PASSWORD })).toMatchObject(tooMany)
  })

  test('password changes count per account', async () => {
    const { accounts, as } = await setup()
    await accounts.signUp({ username: 'ana', password: PASSWORD })
    await as('ana')
    for (let i = 0; i < 5; i++)
      expect(await accounts.changePassword({ currentPassword: 'wrong password here', newPassword: 'another long password' })).toMatchObject(
        { ok: false },
      )
    expect(await accounts.changePassword({ currentPassword: PASSWORD, newPassword: 'another long password' })).toMatchObject(tooMany)
  })

  test("counts under Better Auth's own keys, in the store it is given", async () => {
    const keys: string[] = []
    const inner = memoryRateLimit(frozenClock)
    const storage: BetterAuthRateLimitStorage = { consume: (key, rule) => (keys.push(key), inner.consume(key, rule)) }
    const { accounts, from } = await setup({ storage })
    from('198.51.100.7')
    await accounts.signIn({ login: 'Ana', password: PASSWORD })
    await accounts.signIn({ login: 'ana@example.com', password: PASSWORD })
    expect(keys).toEqual(['198.51.100.7|/sign-in/username', '198.51.100.7|/sign-in/email'])
  })

  test("'off' counts nothing (E2E runs), and is refused on a production server", async () => {
    const env = process.env
    process.env = { ...env, NODE_ENV: 'production' }
    try {
      expect(() =>
        authServer({ auth: { api: {} as never, options: {} }, headers: () => new Headers(), roleOf, canOpenAdmin, rateLimit: 'off' }),
      ).toThrow('E2E runs only')
    } finally {
      process.env = env
    }
    const warn = console.warn
    console.warn = () => {}
    const { accounts, from } = await setup('off').finally(() => (console.warn = warn))
    from('198.51.100.7')
    for (let i = 0; i < 12; i++)
      expect(await accounts.signIn({ login: 'nobody', password: PASSWORD })).toMatchObject({
        ok: false,
        code: 'INVALID_USERNAME_OR_PASSWORD',
      })
  })
})
