/**
 * Sign-up and a passkey for a session that isn't new, with a real Better Auth on an in-memory database: through authServer, as the
 * website, and through /api/auth, as the phone app.
 */
import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import { accountTextEn, errorText } from '../account/text'
import { authSettings, memoryRateLimit, RATE_LIMIT_RULES, standardAuthOptions, type StandardAuthInput } from '../auth'
import { defineRoles } from './rules'
import { authServer } from './server'

const SITE = 'http://localhost:3000'
const PASSWORD = 'correct horse battery'
const IP = '198.51.100.7'
const { roleOf, canOpenAdmin } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }
type More = Partial<Pick<StandardAuthInput<{ ac: typeof ac; roles: typeof roles }>, 'signUpEmail'>>

async function setup({ env = {}, store = true, ...more }: More & { env?: Record<string, string>; store?: boolean } = {}) {
  const db = new Database(':memory:')
  // A frozen clock keeps a test's tries in one window; with the 40 minutes that are left of this one.
  const now = Math.floor(1_800_000_000 / 3600) * 3_600_000 + 20 * 60_000
  const keys: string[] = []
  const inner = memoryRateLimit(() => now)
  const storage = { consume: (key: string, rule: { window: number; max: number }) => (keys.push(key), inner.consume(key, rule)) }
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ BETTER_AUTH_SECRET: 'test-secret-'.padEnd(40, 'x'), ...env }),
    ...(store ? { rateLimitStorage: storage } : {}),
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set<string>(),
    usernameFallback: 'member',
    usernameChanges: {},
    reservedUsernames: ['example'],
    ...more,
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const headers = new Headers({ origin: SITE, 'cf-connecting-ip': IP })
  const accounts = authServer({ auth: async () => auth, headers: () => headers, roleOf, canOpenAdmin, rateLimit: { storage } })
  const send = (path: string, init: RequestInit = {}, ip = IP) =>
    auth.handler(
      new Request(`${SITE}/api/auth${path}`, {
        ...init,
        headers: {
          'content-type': 'application/json',
          origin: SITE,
          'cf-connecting-ip': ip,
          ...Object.fromEntries(new Headers(init.headers)),
        },
      }),
    )
  const post = (path: string, body: unknown, ip?: string) => send(path, { method: 'POST', body: JSON.stringify(body) }, ip)
  const form = (username: string, more: Record<string, unknown> = {}) => ({
    username,
    name: username,
    email: `${username}@example.com`,
    password: PASSWORD,
    ...more,
  })
  /** A sign-up as the phone app sends it, and the code it gets. */
  const phone = async (username: string, more: Record<string, unknown> = {}, ip?: string) => {
    const response = await post('/sign-up/email', form(username, more), ip)
    const body: unknown = await response.json()
    const code = typeof body === 'object' && body !== null && 'code' in body ? body.code : null
    return { status: response.status, code, wait: response.headers.get('x-retry-after') }
  }
  const user = (username: string) =>
    db.query<{ name: string; image: string | null }, [string]>('select name, image from user where username = ?').get(username)
  return { db, auth, accounts, send, post, phone, user, keys }
}

const TRIES = RATE_LIMIT_RULES['/sign-up/tries'].max
const taken = { ok: false, code: 'USERNAME_IS_ALREADY_TAKEN' }

describe('looking for a free username', () => {
  test('taken, reserved and mistyped tries never close sign-up, on the website or in the app', async () => {
    const { accounts, phone } = await setup()
    expect(await accounts.signUp({ username: 'alex', password: PASSWORD })).toEqual({ ok: true })
    for (let i = 0; i < 6; i++) expect(await accounts.signUp({ username: 'alex', password: PASSWORD })).toEqual(taken)
    expect(await accounts.signUp({ username: 'Admin', password: PASSWORD })).toEqual(taken)
    expect(await accounts.signUp({ username: 'alexfree77', password: 'short' })).toEqual({ ok: false, code: 'PASSWORD_TOO_SHORT' })
    expect(await accounts.signUp({ username: 'alexfree77', password: PASSWORD, email: 'alex@' })).toEqual({
      ok: false,
      code: 'INVALID_EMAIL',
    })
    expect(await accounts.signUp({ username: 'alexfree77', password: PASSWORD })).toEqual({ ok: true })

    const other = '203.0.113.9'
    for (let i = 0; i < 6; i++) expect(await phone('ALEX', {}, other)).toMatchObject({ status: 400, code: 'USERNAME_IS_ALREADY_TAKEN' })
    expect(await phone('example', {}, other)).toMatchObject({ code: 'USERNAME_IS_ALREADY_TAKEN' })
    expect(await phone('alexfree78', {}, other)).toEqual({ status: 200, code: null, wait: null })
  })

  test('a name somebody left is still theirs: taken, and no sign-up counted', async () => {
    const { db, accounts, phone, keys } = await setup()
    await accounts.signUp({ username: 'maria', password: PASSWORD })
    const later = new Date(Date.now() + 86_400_000).toISOString()
    db.run("insert into usernameHold (id, username, userId, changedAt, until) select 'h', 'zoe', id, ?, ? from user", [later, later])
    keys.length = 0
    expect(await accounts.signUp({ username: 'zoe', password: PASSWORD })).toEqual(taken)
    expect(await phone('zoe')).toMatchObject({ code: 'USERNAME_IS_ALREADY_TAKEN' })
    expect(keys).not.toContain(`${IP}|/sign-up/email`)
  })

  test('new accounts keep their own, lower limit, through both doors together', async () => {
    const { accounts, phone } = await setup()
    for (const name of ['ada', 'bea']) expect(await accounts.signUp({ username: name, password: PASSWORD })).toEqual({ ok: true })
    for (const name of ['cleo', 'dora', 'elsa']) expect(await phone(name)).toMatchObject({ status: 200 })
    expect(await accounts.signUp({ username: 'faye', password: PASSWORD })).toMatchObject({ ok: false, code: 'TOO_MANY_REQUESTS' })
    expect(await phone('faye')).toEqual({ status: 429, code: 'TOO_MANY_REQUESTS', wait: '2400' })
  })

  test('names can’t be listed: tries have a limit, and count with the live check', async () => {
    const { accounts, phone, keys } = await setup()
    await accounts.signUp({ username: 'alex', password: PASSWORD })
    const ip = '203.0.113.9'
    const answers = []
    for (let i = 0; i < TRIES + 5; i++) answers.push((await phone('alex', {}, ip)).code)
    expect(answers.filter((code) => code === 'USERNAME_IS_ALREADY_TAKEN')).toHaveLength(TRIES)
    expect(answers.slice(TRIES)).toEqual(Array(5).fill('TOO_MANY_REQUESTS'))
    expect(keys.filter((key) => key === `${ip}|/is-username-available`)).toHaveLength(TRIES)
    expect(TRIES).toBeLessThanOrEqual(RATE_LIMIT_RULES['/is-username-available'].max)
  })

  test('asking whether an email address has an account still counts as a sign-up', async () => {
    const { accounts, phone } = await setup()
    await accounts.signUp({ username: 'ana', password: PASSWORD, email: 'ana@example.com' })
    const ip = '203.0.113.9'
    const answers = []
    for (let i = 0; i < 7; i++) answers.push((await phone(`probe${i}`, { email: 'ana@example.com' }, ip)).code)
    expect(answers).toEqual([...Array(5).fill('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'), 'TOO_MANY_REQUESTS', 'TOO_MANY_REQUESTS'])
  })

  test('the check has no address, and answers nothing while sign-up is closed', async () => {
    const { auth, post, send } = await setup({ env: { SIGN_UP: 'off' } })
    for (const path of ['/sign-up/problem', '/sign-up-problem', '/sign-up/tries', '/signUpProblem'])
      expect((await post(path, { username: 'ana' })).status).toBe(404)
    expect((await send('/sign-up/email')).status).toBe(404)
    expect(await auth.api.signUpProblem({ body: { username: 'admin' } })).toEqual({ code: null })
  })

  test('without a store of the app’s, Better Auth counts the app’s sign-ups as before', async () => {
    const { phone } = await setup({ store: false })
    const codes = []
    for (let i = 0; i < 6; i++) codes.push((await phone(`user${i}`)).status)
    expect(codes).toEqual([200, 200, 200, 200, 200, 429])
  })
})

describe('what a sign-up may store', () => {
  test('no long or disguised name, no long address, however it is sent', async () => {
    for (const store of [true, false]) {
      const { db, phone } = await setup({ store })
      expect(await phone('big', { name: `<b>${'x'.repeat(3_000_000)}` })).toMatchObject({ status: 400, code: 'NAME_TOO_LONG' })
      expect(await phone('tag', { name: '<b>Ana' })).toMatchObject({ status: 400, code: 'NAME_CHARACTERS' })
      expect(await phone('turned', { name: 'Ana \u202egpj' })).toMatchObject({ status: 400, code: 'NAME_CHARACTERS' })
      expect(await phone('far', { email: `${'x'.repeat(300)}@example.com` })).toMatchObject({ status: 400, code: 'INVALID_EMAIL' })
      expect(db.query('select 1 from user').all()).toEqual([])
    }
  })

  test('a picture only from Google; without a name, the username', async () => {
    const { phone, user } = await setup()
    const google = 'https://lh3.googleusercontent.com/a/abc=s96-c'
    await phone('ana', { image: 'https://tracker.example/p.gif?who', name: '  ' })
    await phone('bea', { image: google, name: ' Bea Lopez ' })
    await phone('cleo', { image: `${google}${'x'.repeat(3000)}` })
    await phone('dora', { image: 'https://tracker.example/.googleusercontent.com' })
    expect(user('ana')).toEqual({ name: 'ana', image: null })
    expect(user('bea')).toEqual({ name: 'Bea Lopez', image: google })
    expect([user('cleo')?.image, user('dora')?.image]).toEqual([null, null])
  })
})

describe('ordinary mistakes get words', () => {
  const words = (answer: { ok: boolean; code?: string }) => errorText(accountTextEn, answer.code)

  test('an address in use, and half an address, at sign-up and at sign-in', async () => {
    const { accounts } = await setup()
    await accounts.signUp({ username: 'maria', password: PASSWORD, email: 'maria@example.com' })
    const inUse = await accounts.signUp({ username: 'maria2', password: PASSWORD, email: 'maria@example.com' })
    expect(words(inUse)).toBe('An account already uses this email.')
    for (const answer of [
      await accounts.signUp({ username: 'maria3', password: PASSWORD, email: 'maria@' }),
      // Better Auth's own check is stricter than ours
      await accounts.signUp({ username: 'maria3', password: PASSWORD, email: 'maria@example.c' }),
      await accounts.signIn({ login: 'maria@', password: PASSWORD }),
    ]) {
      expect(answer).toEqual({ ok: false, code: 'INVALID_EMAIL' })
      expect(words(answer)).toContain('isn’t complete')
    }
  })

  test('an app that asks for no address never refuses one', async () => {
    const { accounts, phone } = await setup({ signUpEmail: 'none' })
    expect(await accounts.signUp({ username: 'maria', password: PASSWORD, email: 'maria@' })).toEqual({ ok: true })
    expect(await phone('ana', { email: 'ana@' })).toMatchObject({ status: 200 })
  })
})

test('a passkey after more than a day: asks to sign in again, with words, and then works', async () => {
  const { db, post, send } = await setup()
  await post('/sign-up/email', { username: 'ana', name: 'ana', email: 'ana@example.com', password: PASSWORD })
  const signIn = async () => {
    const response = await post('/sign-in/username', { username: 'ana', password: PASSWORD })
    return response.headers.get('set-auth-token') ?? ''
  }
  const options = async (token: string) => {
    const response = await send('/passkey/generate-register-options', { headers: { authorization: `Bearer ${token}` } })
    const body: unknown = await response.json()
    return { status: response.status, code: typeof body === 'object' && body !== null && 'code' in body ? String(body.code) : undefined }
  }
  const old = await signIn()
  db.run('update session set createdAt = ?', [new Date(Date.now() - 25 * 3_600_000).toISOString()])
  const refused = await options(old)
  expect(refused).toEqual({ status: 403, code: 'SESSION_NOT_FRESH' })
  expect(errorText(accountTextEn, refused.code)).toContain('sign in again with your password or Google, then add the passkey')
  expect(await options(await signIn())).toEqual({ status: 200, code: undefined })
})
