/**
 * Username changes with a real Better Auth on an in-memory bun:sqlite database: the live check (signed
 * in only; reserved and held names aren't free), the change through /update-user (the display username
 * follows), the left name held for its account, the undo, one change a month, and the preset without
 * `usernameChanges` (usernames fixed, reserved names still refused).
 */
import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import { authSettings, RATE_LIMIT_RULES, standardAuthOptions } from '../auth'
import { authServer } from './server'

const SITE = 'http://localhost:3000'
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }
const PASSWORD = 'correct horse battery'

async function makeAuth(changes: boolean) {
  const db = new Database(':memory:')
  const options = standardAuthOptions({
    // The second lock: what each address does if an app opens it.
    openPaths: ['/is-username-available', '/update-user', '/username-change-status'],
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1' }),
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set(),
    usernameFallback: 'member',
    reservedUsernames: ['example'],
    ...(changes ? { usernameChanges: {} } : {}),
  })
  const { runMigrations } = await getMigrations(options)
  await runMigrations()
  return { auth: betterAuth(options), db }
}

type Auth = Awaited<ReturnType<typeof makeAuth>>['auth']

const post = (auth: Auth, path: string, body: unknown, token?: string) =>
  auth.handler(
    new Request(`${SITE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  )

async function signUp(auth: Auth, username: string): Promise<string> {
  const answer = await post(auth, '/sign-up/email', { name: username, username, email: `${username}@example.com`, password: PASSWORD })
  expect(answer.status).toBe(200)
  const token = answer.headers.get('set-auth-token')
  if (!token) throw new Error('no token')
  return token
}

const available = async (auth: Auth, username: string, token?: string) => {
  const answer = await post(auth, '/is-username-available', { username }, token)
  return { status: answer.status, body: (await answer.json()) as { available?: boolean; code?: string } }
}

const change = async (auth: Auth, token: string, body: Record<string, string>) => {
  const answer = await post(auth, '/update-user', body, token)
  return { status: answer.status, body: (await answer.json()) as { code?: string } }
}

const me = async (auth: Auth, token: string) =>
  (await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }), query: { disableCookieCache: true } }))?.user

describe('username changes (usernameChanges on)', () => {
  test('the live check answers signed-in people only', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    await signUp(auth, 'bob')
    expect((await available(auth, 'bob')).status).toBe(401)
    expect((await available(auth, 'bob', ana)).body.available).toBe(false)
    expect((await available(auth, 'anna.k', ana)).body.available).toBe(true)
  })

  test('reserved names and their look-alikes are never free, nor can anyone sign up with them', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    for (const name of ['admin', 'Adm1n', 'a.d.m.i.n', 'support', 'examp1e'])
      expect({ name, ...(await available(auth, name, ana)).body }).toEqual({ name, available: false })
    expect((await change(auth, ana, { username: 'support' })).body.code).toBe('USERNAME_IS_ALREADY_TAKEN')
    const answer = await post(auth, '/sign-up/email', { name: 'x', username: 'adm1n', email: 'x@example.com', password: PASSWORD })
    expect(answer.status).toBe(400)
  })

  test('Unicode look-alikes are refused as invalid', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    // A Cyrillic "а", and the Kelvin sign that lower-cases to "k".
    for (const name of ['аdmin', 'kelvinK']) {
      const { status, body } = await available(auth, name, ana)
      expect(status).toBe(422)
      expect(body.code).toBe('INVALID_USERNAME')
    }
  })

  test('a change: the display username follows, the old name is held, and only its owner can take it back', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    const bob = await signUp(auth, 'bob')

    expect((await change(auth, ana, { username: 'Anna.K' })).status).toBe(200)
    expect(await me(auth, ana)).toMatchObject({ username: 'anna.k', displayUsername: 'Anna.K' })

    // "ana" is held for Ana: taken for Bob and for new accounts, free for Ana.
    expect((await available(auth, 'ana', bob)).body.available).toBe(false)
    expect((await change(auth, bob, { username: 'ana' })).body.code).toBe('USERNAME_IS_ALREADY_TAKEN')
    expect((await post(auth, '/sign-up/email', { name: 'x', username: 'ana', email: 'x@example.com', password: PASSWORD })).status).toBe(
      400,
    )
    expect((await available(auth, 'ana', ana)).body.available).toBe(true)

    // A second change within the month is refused; taking the held name back is an undo, allowed.
    expect((await change(auth, ana, { username: 'ana.two' })).body.code).toBe('USERNAME_CHANGED_RECENTLY')
    expect((await change(auth, ana, { username: 'ana' })).status).toBe(200)
    expect(await me(auth, ana)).toMatchObject({ username: 'ana', displayUsername: 'ana' })
    // Now "anna.k" is the held one.
    expect((await available(auth, 'anna.k', bob)).body.available).toBe(false)
  })

  test('the status says when the next change is allowed', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    const status = async () =>
      (await auth.api.usernameChangeStatus({ headers: new Headers({ authorization: `Bearer ${ana}` }) })).nextChangeAt
    expect(await status()).toBeNull()
    await change(auth, ana, { username: 'ana.k' })
    const next = await status()
    expect(next).not.toBeNull()
    const days = (new Date(next ?? 0).getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(29.9)
    expect(days).toBeLessThanOrEqual(30)
  })

  test('a display username must be the username, in another case at most', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    expect((await change(auth, ana, { displayUsername: 'bob' })).body.code).toBe('INVALID_DISPLAY_USERNAME')
    expect((await change(auth, ana, { displayUsername: 'ANA' })).status).toBe(200)
    expect(await me(auth, ana)).toMatchObject({ username: 'ana', displayUsername: 'ANA' })
    const answer = await post(auth, '/sign-up/email', {
      name: 'x',
      username: 'carl',
      displayUsername: 'admin',
      email: 'c@example.com',
      password: PASSWORD,
    })
    expect(answer.status).toBe(400)
  })

  test('changing the case only is not a change (no hold, no wait)', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    expect((await change(auth, ana, { username: 'Ana' })).status).toBe(200)
    expect((await change(auth, ana, { username: 'ana.k' })).status).toBe(200)
  })

  test('authServer: checkUsername and changeUsername', async () => {
    const { auth } = await makeAuth(true)
    const ana = await signUp(auth, 'ana')
    await signUp(auth, 'bob')
    const headers = new Headers({ authorization: `Bearer ${ana}` })
    const accounts = authServer({
      auth,
      headers: () => headers,
      roleOf: () => 'user',
      canOpenAdmin: () => false,
      rateLimit: 'off',
    })
    expect(await accounts.checkUsername({ username: 'ANA' })).toEqual({ ok: true, state: 'same' })
    expect(await accounts.checkUsername({ username: 'ab' })).toEqual({ ok: true, state: 'invalid', code: 'USERNAME_TOO_SHORT' })
    expect(await accounts.checkUsername({ username: 'a b' })).toEqual({ ok: true, state: 'invalid', code: 'INVALID_USERNAME' })
    expect(await accounts.checkUsername({ username: 'bob' })).toEqual({ ok: true, state: 'taken' })
    expect(await accounts.checkUsername({ username: 'admin' })).toEqual({ ok: true, state: 'taken' })
    expect(await accounts.checkUsername({ username: 'Ana.New' })).toEqual({ ok: true, state: 'free' })
    expect(await accounts.changeUsername({ username: 'Ana.New' })).toEqual({ ok: true })
    expect((await accounts.viewer({ fresh: true }))?.username).toBe('Ana.New')
    expect((await accounts.usernameStatus()).nextChangeAt).not.toBeNull()
    expect(await accounts.changeUsername({ username: 'bob' })).toEqual({ ok: false, code: 'USERNAME_IS_ALREADY_TAKEN' })
  })
})

describe('without usernameChanges', () => {
  test('usernames are fixed after sign-up, and reserved names are refused at sign-up', async () => {
    const { auth } = await makeAuth(false)
    const ana = await signUp(auth, 'ana')
    expect((await change(auth, ana, { username: 'ana.k' })).body.code).toBe('USERNAME_IS_IMMUTABLE')
    expect((await change(auth, ana, { displayUsername: 'bob' })).body.code).toBe('USERNAME_IS_IMMUTABLE')
    expect((await change(auth, ana, { name: 'Ana K' })).status).toBe(200)
    const answer = await post(auth, '/sign-up/email', { name: 'x', username: 'support', email: 'x@example.com', password: PASSWORD })
    expect(answer.status).toBe(400)
  })
})

test('rate limits cover the live check (generous) and the change (strict)', () => {
  expect(RATE_LIMIT_RULES['/is-username-available']).toEqual({ window: 60, max: 30 })
  expect(RATE_LIMIT_RULES['/update-user']).toEqual({ window: 60, max: 5 })
})
