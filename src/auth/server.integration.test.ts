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
import { authSettings, standardAuthOptions } from '../auth'
import { defineRoles } from './rules'
import { AUTH_SERVER_CODES, authServer } from './server'

const SITE = 'http://localhost:3000'
const { roleOf, canOpenAdmin } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }
const PASSWORD = 'correct horse battery'

async function setup() {
  const db = new Database(':memory:')
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1' }),
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set<string>(),
    usernameFallback: 'member',
    beforeDeleteUser: async () => {},
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  let current = new Headers({ origin: SITE })
  const accounts = authServer({ auth: async () => auth, headers: () => current, roleOf, canOpenAdmin })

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
  return { db, accounts, as, anonymous }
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
