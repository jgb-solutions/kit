/**
 * The preset with a real Better Auth, on an in-memory bun:sqlite database: sign-up, username and email
 * sign-in, the Bearer session the mobile app uses, the first admins, usernames for accounts made
 * without one, closed sign-up, and the signed-in flag cookie.
 */
import { Database } from 'bun:sqlite'
import { describe, expect, expectTypeOf, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import { authSettings, standardAuthOptions, toAuthUser } from './auth'
import { onlyOpenPaths, OPEN_AUTH_PATHS } from './auth/open-paths'
import { defineRoles } from './auth/rules'

const SITE = 'http://localhost:3000'
const { roleOf } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }

async function makeAuth(env: Record<string, string> = {}, more: { keepSessionOrigin?: boolean } = {}) {
  const db = new Database(':memory:')
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1', ADMIN_EMAILS: 'boss@example.com,boss2@example.com', ...env }),
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async (candidates) => {
      const rows = db
        .query<{ username: string }, string[]>(`select username from user where username in (${candidates.map(() => '?').join(',')})`)
        .all(...candidates)
      return new Set(rows.map((row) => row.username))
    },
    usernameFallback: 'member',
    signedInFlag: 'example_in',
    beforeDeleteUser: async () => {},
    ...more,
  })
  const { runMigrations } = await getMigrations(options)
  await runMigrations()
  return { auth: betterAuth(options), db, options }
}

const json = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${SITE}/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: SITE, ...headers },
    body: JSON.stringify(body),
  })

describe('standardAuthOptions with Better Auth', () => {
  test('sign-up with a username, then sign-in by username and by email, and a Bearer session', async () => {
    const { auth } = await makeAuth()
    const signUp = await auth.handler(
      json('/sign-up/email', { name: 'Ana', username: 'ana', email: 'ana@example.com', password: 'correct horse battery' }),
    )
    expect(signUp.status).toBe(200)
    expect(signUp.headers.get('set-cookie')).toContain('example_in=1')

    const byUsername = await auth.handler(json('/sign-in/username', { username: 'ana', password: 'correct horse battery' }))
    expect(byUsername.status).toBe(200)
    const token = byUsername.headers.get('set-auth-token')
    expect(token).toBeTruthy()

    const byEmail = await auth.handler(json('/sign-in/email', { email: 'ana@example.com', password: 'correct horse battery' }))
    expect(byEmail.status).toBe(200)

    const session = await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) })
    expect(toAuthUser(session?.user, roleOf)).toMatchObject({ username: 'ana', email: 'ana@example.com', role: 'user' })

    const wrong = await auth.handler(json('/sign-in/username', { username: 'ana', password: 'wrong password!!' }))
    expect(wrong.status).toBe(401)
  })

  test('a session keeps no internet address and no browser, by any sign-in and with the app’s own hooks, unless the app asks', async () => {
    const from = { 'cf-connecting-ip': '203.0.113.7', 'user-agent': 'Example Browser' }
    const signedIn = async (auth: { handler: (request: Request) => Promise<Response> }) => {
      const body = { name: 'Ana', username: 'ana', email: 'ana@example.com', password: 'correct horse battery' }
      expect((await auth.handler(json('/sign-up/email', body, from))).status).toBe(200)
      expect((await auth.handler(json('/sign-in/username', body, from))).status).toBe(200)
    }
    const saved = (db: Database) => db.query<Record<string, unknown>, []>('select ipAddress, userAgent from session').all()

    const { auth, db, options } = await makeAuth()
    await signedIn(auth)
    expect(saved(db)).toEqual(Array(2).fill({ ipAddress: null, userAgent: null }))

    const seen: unknown[] = []
    const own = betterAuth({
      ...options,
      databaseHooks: { session: { create: { before: async (session) => void seen.push(session.ipAddress) } } },
    })
    expect((await own.handler(json('/sign-in/username', { username: 'ana', password: 'correct horse battery' }, from))).status).toBe(200)
    expect(seen).toEqual([null])
    expect(saved(db)).toEqual(Array(3).fill({ ipAddress: null, userAgent: null }))

    const kept = await makeAuth({}, { keepSessionOrigin: true })
    await signedIn(kept.auth)
    expect(saved(kept.db)).toEqual(Array(2).fill({ ipAddress: '203.0.113.7', userAgent: 'Example Browser' }))
  })

  test('only the addresses the kit uses are answered; the rest of the library is a 404, however it is written', async () => {
    const { auth, db } = await makeAuth()
    const signUp = await auth.handler(
      json('/sign-up/email', { name: 'Ana', username: 'ana', email: 'ana@example.com', password: 'correct horse battery' }),
    )
    const headers = { authorization: `Bearer ${signUp.headers.get('set-auth-token')}` }
    const everything = Object.values(auth.api).flatMap((endpoint) => {
      const path: unknown = 'path' in endpoint ? endpoint.path : undefined
      return typeof path === 'string' ? [path] : []
    })
    expect(everything.length).toBeGreaterThan(50)
    const open = new Set<string>(OPEN_AUTH_PATHS)
    // Each open one exists: a renamed address would leave the phone app with nothing.
    for (const path of open)
      if (path !== '/google/nonce') expect(everything).toContain(path === '/callback/google' ? '/callback/:id' : path)
    for (const path of everything.filter((path) => !open.has(path)))
      for (const method of ['GET', 'POST']) {
        const body = method === 'POST' ? { body: '{}' } : {}
        const request = new Request(`${SITE}/api/auth${path}`, {
          method,
          headers: { ...headers, origin: SITE, 'content-type': 'application/json' },
          ...body,
        })
        expect(`${method} ${path} ${(await auth.handler(request)).status}`).toBe(`${method} ${path} 404`)
      }
    for (const path of [
      '/delete-user/',
      '//delete-user',
      '/%64elete-user',
      '/Delete-User',
      '/sign-out/../delete-user',
      '/delete-user?x=1',
      '/callback/github',
    ])
      expect((await auth.handler(json(path, {}, headers))).status).toBe(404)
    expect(db.query('select 1 from user').all()).toHaveLength(1)
    expect((await auth.handler(new Request(`${SITE}/api/auth/list-accounts`, { headers }))).status).toBe(200)
  })

  test('a closed address is logged once, by its path only; openPaths opens one', async () => {
    const lines: string[] = []
    const plugin = onlyOpenPaths(['/get-session'])
    const ctx = { baseURL: `${SITE}/api/auth`, logger: { warn: (line: string) => lines.push(line) } } as unknown as Parameters<
      typeof plugin.onRequest
    >[1]
    const ask = (path: string) =>
      plugin.onRequest(
        new Request(`${SITE}/api/auth${path}`, { headers: { authorization: 'Bearer secret-token', cookie: 'a=secret' } }),
        ctx,
      )
    expect(await ask('/get-session?x=1')).toBeUndefined()
    for (const path of [
      '/update-user?email=ana@example.com',
      '/update-user',
      '/reset-password/Xy9secret',
      '/Ana',
      '/profile/ana',
      '/admin/list-users',
    ])
      await ask(path)
    expect(lines.map((line) => line.split(': ')[2]?.split(' (')[0])).toEqual([
      'GET /update-user',
      'GET /reset-password/:other',
      'GET /:other',
      'GET /profile/:other',
      'GET /admin/list-users',
    ])
    expect(lines.join()).not.toMatch(/secret|ana/i)
    for (let i = 0; i < 200; i++) await ask(`/admin/${'a'.repeat((i % 20) + 1)}${'b'.repeat(Math.floor(i / 20) + 1)}`)
    expect(lines).toHaveLength(50)
  })

  test("the plugins' endpoints keep their types through the preset", async () => {
    const { auth } = await makeAuth()
    expectTypeOf(auth.api.signInUsername).toBeFunction()
    expectTypeOf(auth.api.listPasskeys).toBeFunction()
    expectTypeOf(auth.api.setRole).toBeFunction()
    expectTypeOf(auth.api.banUser).toBeFunction()
  })

  test('passwords shorter than 12 characters are refused', async () => {
    const { auth } = await makeAuth()
    const response = await auth.handler(
      json('/sign-up/email', { name: 'Ben', username: 'ben', email: 'ben@example.com', password: 'short' }),
    )
    expect(response.status).toBe(400)
  })

  test('signing up with an address in ADMIN_EMAILS does not make an admin: the address is not confirmed', async () => {
    const { auth } = await makeAuth()
    const response = await auth.handler(
      json('/sign-up/email', { name: 'Boss', username: 'boss', email: 'Boss@Example.com', password: 'correct horse battery' }),
    )
    expect(response.status).toBe(200)
    const body: unknown = await response.json()
    expect(body).toMatchObject({ user: { role: 'user', emailVerified: false } })
    // Claiming a confirmed address in the request changes nothing; asking for a role is refused.
    const claimed = await auth.handler(
      json('/sign-up/email', {
        name: 'B2',
        username: 'boss2',
        email: 'boss2@example.com',
        password: 'correct horse battery',
        emailVerified: true,
      }),
    )
    expect(await claimed.json()).toMatchObject({ user: { role: 'user', emailVerified: false } })
    const asked = await auth.handler(
      json('/sign-up/email', {
        name: 'B3',
        username: 'boss3',
        email: 'boss3@example.com',
        password: 'correct horse battery',
        role: 'admin',
      }),
    )
    expect(asked.status).toBe(400)
  })

  test('an account created with Google (a confirmed address) in ADMIN_EMAILS starts as admin', async () => {
    const { auth } = await makeAuth()
    const ctx = await auth.$context
    const created = await ctx.internalAdapter.createUser(
      { name: 'Boss', email: 'boss@example.com', emailVerified: true },
      { method: 'oauth' },
    )
    expect(created).toMatchObject({ role: 'admin' })
  })

  test('an account made without a username gets one from its name, with a number when taken', async () => {
    const { auth } = await makeAuth()
    await auth.api.signUpEmail({
      body: { name: 'Marie Dupont', username: 'mariedupont', email: 'm1@example.com', password: 'correct horse battery' },
    })
    const ctx = await auth.$context
    const created = await ctx.internalAdapter.createUser({ name: 'Marie Dupont', email: 'm2@example.com' }, { method: 'oauth' })
    expect(created).toMatchObject({ username: expect.stringMatching(/^mariedupont\d{2}$/), role: 'user' })
  })

  test('SIGN_UP=off closes sign-up', async () => {
    const { auth } = await makeAuth({ SIGN_UP: 'off' })
    const response = await auth.handler(
      json('/sign-up/email', { name: 'Cy', username: 'cy', email: 'cy@example.com', password: 'correct horse battery' }),
    )
    expect(response.status).toBe(400)
  })

  test('sign-out clears the signed-in flag', async () => {
    const { auth } = await makeAuth()
    const signUp = await auth.handler(
      json('/sign-up/email', { name: 'Di', username: 'di', email: 'di@example.com', password: 'correct horse battery' }),
    )
    const token = signUp.headers.get('set-auth-token') ?? ''
    const out = await auth.handler(json('/sign-out', {}, { authorization: `Bearer ${token}` }))
    expect(out.headers.get('set-cookie')).toMatch(/example_in=;.*Max-Age=0/i)
  })
})
