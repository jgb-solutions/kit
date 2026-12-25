/**
 * "An account already uses this address. Is it yours?" with a real Better Auth and a Google played here. The
 * "misuse" tests are the table of the owner's proposal (2026-12-22), a row or more each.
 */
import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import * as fc from 'fast-check'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { ACCOUNT_SIGN_IN_RULE, authSettings, memoryRateLimit, standardAuthOptions } from '../auth'
import { ACCOUNT_NOT_LINKED, ADDRESS_CODES, ASK_ADDRESS_HEADER, authErrorCode, defineRoles } from './rules'
import { createMobileAuth, type MobileAuth, type PasskeysModule } from './expo'
import { authServer } from './server'

const SITE = 'http://localhost:3000'
const PASSWORD = 'correct horse battery'
const PICTURE = 'https://lh3.googleusercontent.com/a/test'
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }
const { roleOf, canOpenAdmin } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })

type GoogleUser = { email: string; sub: string; verified?: boolean; name?: string }
const keys = await generateKeyPair('RS256')
const realFetch = globalThis.fetch
let googleUser: GoogleUser = { email: '', sub: '' }

/** What Google signs, for the website and for a phone's own Google sheet. */
const idToken = ({ email, sub, verified = true, name = 'Ana Lopez' }: GoogleUser, { key = keys.privateKey, nonce = '' } = {}) =>
  new SignJWT({ email, email_verified: verified, name, picture: PICTURE, ...(nonce && { nonce }) })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer('https://accounts.google.com')
    .setAudience('web-client')
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(key)

beforeAll(async () => {
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' }
  const fake = async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('https://www.googleapis.com/oauth2/v3/certs')) return Response.json({ keys: [jwk] })
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const token = await idToken(googleUser)
      return Response.json({ access_token: 'a', token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile', id_token: token })
    }
    return realFetch(input, init)
  }
  globalThis.fetch = Object.assign(fake, { preconnect: realFetch.preconnect })
})
afterAll(() => {
  globalThis.fetch = realFetch
})

type Setup = {
  env?: Record<string, string>
  ask?: boolean | { phone: boolean }
  signUpEmail?: 'none' | 'optional'
  limits?: boolean
  opened?: boolean
}

async function setup({ env = {}, ask = true, signUpEmail = 'optional', limits = false, opened = true }: Setup = {}) {
  const db = new Database(':memory:')
  const google = { GOOGLE_CLIENT_ID: 'web-client', GOOGLE_CLIENT_SECRET: 'secret' }
  const storage = memoryRateLimit(() => 1_800_000_000_000)
  const settings = authSettings({ ...(limits ? { BETTER_AUTH_SECRET: 'test-secret-'.padEnd(40, 'x') } : { E2E: '1' }), ...google, ...env })
  const options = standardAuthOptions({
    // The second lock: what each address does if an app opens it.
    openPaths: [
      ...(opened ? ['/google-address', '/google-address/connect', '/google-address/new'] : []),
      '/address-notice',
      '/address-notice/seen',
      '/delete-user',
      '/get-session',
    ],
    appName: 'Example',
    siteUrl: SITE,
    settings,
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async (names) =>
      new Set(names.filter((name) => db.query<{ id: string }, [string]>('select id from user where username = ?').get(name) !== null)),
    usernameFallback: 'member',
    askAddressOwner: ask,
    signUpEmail,
    rateLimitStorage: storage,
    beforeDeleteUser: async () => {},
  })
  await (await getMigrations(options)).runMigrations()
  // Better Auth skips its origin check under NODE_ENV=test: on, as on a site.
  const auth = betterAuth({ ...options, advanced: { ...options.advanced, disableOriginCheck: false } })
  const row = (id: string) =>
    db
      .query<{ email: string; emailVerified: number; username: string; role: string; image: string | null }, [string]>(
        'select email, emailVerified, username, role, image from user where id = ?',
      )
      .get(id)
  const waysIn = (id: string) =>
    db
      .query<{ p: string }, [string]>('select providerId as p from account where userId = ? order by providerId')
      .all(id)
      .map((account) => account.p)
  const users = () => db.query<{ n: number }, []>('select count(*) as n from user').get()?.n

  /** A browser: its cookies, Better Auth's routes, and the functions pages call. */
  function browser(ip = '203.0.113.1') {
    const jar = new Map<string, string>()
    const headers = () =>
      new Headers({
        origin: SITE,
        'cf-connecting-ip': ip,
        ...(jar.size ? { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
      })
    const keep = (response: Response) => {
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0] ?? ''
        const at = pair.indexOf('=')
        if (/max-age=0/i.test(cookie) || at === pair.length - 1) jar.delete(pair.slice(0, at))
        else jar.set(pair.slice(0, at), pair.slice(at + 1))
      }
      return response
    }
    const post = async (path: string, body: unknown = {}, extra: Record<string, string> = {}) => {
      const all = headers()
      all.set('content-type', 'application/json')
      for (const [name, value] of Object.entries(extra)) all.set(name, value)
      return keep(await auth.handler(new Request(`${SITE}/api/auth${path}`, { method: 'POST', headers: all, body: JSON.stringify(body) })))
    }
    const get = async (path: string) => keep(await auth.handler(new Request(`${SITE}/api/auth${path}`, { headers: headers() })))
    return {
      jar,
      post,
      get,
      /** The functions a page calls, on this browser's cookies (what they set isn't kept: use the routes for that). */
      accounts: authServer({ auth, headers, roleOf, canOpenAdmin, rateLimit: { storage } }),
      question: async () => (await get('/google-address')).json() as Promise<{ email: string; canCreate: boolean } | null>,
      me: async () => (await auth.api.getSession({ headers: headers(), query: { disableCookieCache: true } }))?.user.id ?? null,
      async signUp(username: string, email: string) {
        const response = await post('/sign-up/email', { name: username, username, email, password: PASSWORD })
        expect(response.status).toBe(200)
        return ((await response.json()) as { user: { id: string } }).user.id
      },
      signIn: (login: string, password = PASSWORD) =>
        login.includes('@') ? post('/sign-in/email', { email: login, password }) : post('/sign-in/username', { username: login, password }),
      /** Continue with Google, back to the page it lands on. */
      async google(user: GoogleUser, pages = { callbackURL: '/lists?a=1', errorCallbackURL: '/sign-in?redirect=%2Flists' }) {
        const started = (await (await post('/sign-in/social', { provider: 'google', ...pages })).json()) as { url: string }
        googleUser = user
        const state = new URL(started.url).searchParams.get('state') ?? ''
        const answer = await get(`/callback/google?code=c&state=${encodeURIComponent(state)}`)
        const url = new URL(answer.headers.get('location') ?? '', SITE)
        return { path: url.pathname, redirect: url.searchParams.get('redirect'), code: authErrorCode(url.searchParams.get('error') ?? '') }
      },
    }
  }
  return { auth, db, row, waysIn, users, browser }
}

const code = async (response: Response) => ((await response.json()) as { code?: string }).code
const ANA: GoogleUser = { email: 'ana@example.com', sub: 'g-ana' }

/** Somebody typed ana@example.com on the account "first"; Ana then continues with Google. */
async function asked(options: Setup = {}) {
  const app = await setup(options)
  const other = app.browser('198.51.100.7')
  const first = await other.signUp('first', 'ana@example.com')
  const ana = app.browser()
  const landed = await ana.google(ANA)
  return { ...app, other, first, ana, landed }
}

describe('the question', () => {
  test('comes back to the sign-in page, with the address and nothing of the other account, and changes nothing', async () => {
    const { ana, landed, first, row, waysIn, users } = await asked()
    expect(landed).toEqual({ path: '/sign-in', redirect: '/lists', code: ADDRESS_CODES.inUse })
    expect(await ana.question()).toEqual({ email: 'ana@example.com', canCreate: true })
    expect(await ana.accounts.googleAddress()).toEqual({ email: 'ana@example.com', canCreate: true })
    // They close the page: as before.
    expect(row(first)).toMatchObject({ email: 'ana@example.com', emailVerified: 0, username: 'first' })
    expect(waysIn(first)).toEqual(['credential'])
    expect(users()).toBe(1)
    expect(await ana.me()).toBeNull()
  })

  test('is off unless the app asks for it: the refusal, as before', async () => {
    const { ana, landed } = await asked({ ask: false })
    expect(landed.code).toBe(ACCOUNT_NOT_LINKED)
    expect(await ana.accounts.googleAddress()).toBeNull()
    expect(await ana.accounts.connectGoogleAddress({ password: PASSWORD })).toEqual({ ok: false, code: ADDRESS_CODES.expired })
  })

  test('a new address, and a confirmed one, never see it', async () => {
    const app = await setup()
    const ana = app.browser()
    expect(await ana.google(ANA)).toEqual({ path: '/lists', redirect: null, code: '' })
    const id = await ana.me()
    const again = app.browser()
    expect((await again.google(ANA)).code).toBe('')
    expect(await again.me()).toBe(id)
  })
})

describe('yes, it is mine', () => {
  test('with the password: Google is connected, the address confirmed, the other devices signed out', async () => {
    const { ana, other, first, row, waysIn, browser } = await asked()
    expect(await other.me()).toBe(first)
    const answer = await ana.post('/google-address/connect', { password: PASSWORD })
    expect(await answer.json()).toEqual({ redirect: '/lists?a=1' })
    expect(await ana.me()).toBe(first)
    expect(await other.me()).toBeNull()
    expect(row(first)).toMatchObject({ email: 'ana@example.com', emailVerified: 1, username: 'first', image: PICTURE })
    expect(waysIn(first)).toEqual(['credential', 'google'])
    // From then on Google signs in by itself.
    const later = browser()
    expect((await later.google(ANA)).code).toBe('')
    expect(await later.me()).toBe(first)
    expect(await later.accounts.addressNotice()).toBe(false)
  })

  test('with a sign-in made after the question (what a passkey does)', async () => {
    const { ana, first, waysIn } = await asked()
    expect((await ana.signIn('first')).status).toBe(200)
    expect((await ana.post('/google-address/connect')).status).toBe(200)
    expect(await ana.me()).toBe(first)
    expect(waysIn(first)).toEqual(['credential', 'google'])
  })

  test('an account that already has a Google account doesn’t get a second one; "no" still works', async () => {
    const { ana, db, first, waysIn } = await asked()
    db.run("insert into account (id, accountId, providerId, userId, createdAt, updatedAt) values ('g', 'g-other', 'google', ?, 0, 0)", [
      first,
    ])
    // A wrong password says only that.
    expect(await code(await ana.post('/google-address/connect', { password: 'not the password' }))).toBe('INVALID_PASSWORD')
    expect(await code(await ana.post('/google-address/connect', { password: PASSWORD }))).toBe('GOOGLE_ALREADY_CONNECTED')
    expect(waysIn(first)).toEqual(['credential', 'google'])
    expect(await ana.me()).toBeNull()
    expect((await ana.post('/google-address/new')).status).toBe(200)
    expect(await ana.me()).not.toBe(first)
  })
})

describe('no, or I cannot get into it', () => {
  test('a new account gets the address; the first keeps everything else and is told once', async () => {
    const { ana, other, first, row, waysIn } = await asked()
    expect(await (await ana.post('/google-address/new')).json()).toEqual({ redirect: '/lists?a=1' })
    const mine = await ana.me()
    expect(mine).not.toBe(first)
    expect(row(mine ?? '')).toMatchObject({ email: 'ana@example.com', emailVerified: 1, username: 'analopez' })
    expect(waysIn(mine ?? '')).toEqual(['google'])
    expect(row(first)?.email).toEndWith('@users.invalid')
    expect(row(first)?.username).toBe('first')
    expect(waysIn(first)).toEqual(['credential'])

    expect(await ana.accounts.addressNotice()).toBe(false)
    expect(await other.me()).toBe(first)
    expect(await other.accounts.addressNotice()).toBe(true)
    expect(await other.accounts.addressNoticeSeen()).toEqual({ ok: true })
    expect(await other.accounts.addressNotice()).toBe(false)
  })

  test('for 30 days the old address and password open the first account, then only its username does', async () => {
    const { ana, first, browser } = await asked()
    await ana.post('/google-address/new')
    const before = browser()
    expect((await before.signIn('Ana@example.com')).status).toBe(200)
    expect(await before.me()).toBe(first)
    expect((await browser().signIn('ana@example.com', 'some other password')).status).toBe(401)
    try {
      setSystemTime(new Date(Date.now() + 31 * 24 * 60 * 60 * 1000))
      expect((await browser().signIn('ana@example.com')).status).toBe(401)
      const after = browser()
      expect((await after.signIn('first')).status).toBe(200)
      expect(await after.me()).toBe(first)
    } finally {
      setSystemTime()
    }
  })

  test("the new account's own password wins with that address", async () => {
    const { auth, ana, browser } = await asked()
    await ana.post('/google-address/new')
    const mine = await ana.me()
    const cookie = [...ana.jar].map(([name, value]) => `${name}=${value}`).join('; ')
    await auth.api.setPassword({ body: { newPassword: PASSWORD }, headers: new Headers({ cookie, origin: SITE }) })
    const later = browser()
    expect((await later.signIn('ana@example.com')).status).toBe(200)
    expect(await later.me()).toBe(mine)
  })

  test('with sign-up closed there is no new account, and the address stays where it was', async () => {
    const app = await setup({ env: { SIGN_UP: 'off' } })
    const { internalAdapter } = await app.auth.$context
    const first = await internalAdapter.createUser({ name: 'first', email: 'ana@example.com', username: 'first' }, { method: 'admin' })
    const ana = app.browser()
    await ana.google(ANA)
    expect(await ana.question()).toEqual({ email: 'ana@example.com', canCreate: false })
    expect(await code(await ana.post('/google-address/new'))).toBe('signup_disabled')
    expect(app.row(first.id)?.email).toBe('ana@example.com')
  })

  test('nothing about the address stays when either account is deleted', async () => {
    const left = (db: Database) =>
      db.query<{ n: number }, []>("select count(*) as n from verification where identifier like '%address%'").get()?.n
    const one = await asked()
    await one.ana.post('/google-address/new')
    expect(left(one.db)).toBe(2)
    expect((await one.other.post('/delete-user', { password: PASSWORD })).status).toBe(200)
    expect(left(one.db)).toBe(0)
  })
})

describe('misuse', () => {
  test('sign-up: typing your address first gives no way into the account you then make with Google', async () => {
    const { ana, other, browser, waysIn } = await asked()
    await ana.post('/google-address/new')
    const mine = (await ana.me()) ?? ''
    // The one who typed it: their old session and their password still open only their own account.
    expect(await other.me()).not.toBe(mine)
    const attacker = browser('198.51.100.7')
    await attacker.signIn('ana@example.com')
    expect(await attacker.me()).not.toBe(mine)
    expect(waysIn(mine)).toEqual(['google'])
  })

  test('sign-up: an address in ADMIN_EMAILS gives nothing until Google confirms it', async () => {
    const { ana, first, row } = await asked({ env: { ADMIN_EMAILS: 'ana@example.com' } })
    expect(row(first)?.role).toBe('user')
    await ana.post('/google-address/connect', { password: PASSWORD })
    // Connected to an account that started as a member: it stays one.
    expect(row(first)?.role).toBe('user')
  })

  test('the question: only for someone Google confirms as the owner of the address', async () => {
    const app = await setup()
    await app.browser().signUp('first', 'ana@example.com')
    const stranger = app.browser()
    expect((await stranger.google({ ...ANA, verified: false })).code).toBe(ACCOUNT_NOT_LINKED)
    expect(await stranger.question()).toBeNull()
    expect(await code(await stranger.post('/google-address/new'))).toBe(ADDRESS_CODES.expired)
    // Without going through Google at all.
    expect(await app.browser().question()).toBeNull()
    expect(await code(await app.browser().post('/google-address/connect', { password: PASSWORD }))).toBe(ADDRESS_CODES.expired)
  })

  test('yes: password tries count with sign-in, per account, whatever the client address', async () => {
    const { ana, first, browser, waysIn } = await asked({ limits: true })
    expect(await code(await ana.post('/google-address/connect', { password: 'a wrong password' }))).toBe('INVALID_PASSWORD')
    for (let i = 1; i < ACCOUNT_SIGN_IN_RULE.max; i++) await browser(`192.0.2.${i}`).signIn('ana@example.com', 'a wrong password')
    // Too many now, even with the right one, and nothing is spent or joined.
    expect(await code(await ana.post('/google-address/connect', { password: PASSWORD }))).toBe('TOO_MANY_REQUESTS')
    expect(waysIn(first)).toEqual(['credential'])
    expect(await ana.question()).not.toBeNull()
  })

  test('yes: a client address gets 10 answers a minute, through the page functions too', async () => {
    const { ana } = await asked({ limits: true })
    for (let i = 0; i < 10; i++)
      expect(await ana.accounts.connectGoogleAddress({ password: 'a wrong password' })).toEqual({ ok: false, code: 'INVALID_PASSWORD' })
    expect(await ana.accounts.connectGoogleAddress({ password: PASSWORD })).toMatchObject({ ok: false, code: 'TOO_MANY_REQUESTS' })
  })

  test('yes: a passkey (any sign-in) to another account is refused, and signed out again', async () => {
    const { ana, first, browser, waysIn } = await asked()
    await browser().signUp('second', 'second@example.com')
    await ana.signIn('second')
    expect(await code(await ana.post('/google-address/connect'))).toBe(ADDRESS_CODES.otherAccount)
    expect(await ana.me()).toBeNull()
    expect(waysIn(first)).toEqual(['credential'])
    // The question still waits: the right account can answer.
    expect(await ana.question()).not.toBeNull()
  })

  test('yes: a session from before the question proves nothing', async () => {
    const app = await setup()
    const ana = app.browser()
    const first = await ana.signUp('first', 'ana@example.com')
    app.db.run('update session set createdAt = ?', [new Date(Date.now() - 60_000).toISOString()])
    await ana.google(ANA)
    expect(await code(await ana.post('/google-address/connect'))).toBe(ADDRESS_CODES.proof)
    expect(app.waysIn(first)).toEqual(['credential'])
    expect(await code(await app.browser().post('/google-address/connect'))).toBe(ADDRESS_CODES.expired)
  })

  test('yes: a suspended account stays closed', async () => {
    const { ana, first, db, waysIn } = await asked()
    db.run('update user set banned = 1 where id = ?', [first])
    expect(await code(await ana.post('/google-address/connect', { password: PASSWORD }))).toBe('BANNED_USER')
    expect(waysIn(first)).toEqual(['credential'])
    expect(await ana.me()).toBeNull()
  })

  test('no: takes the address and nothing else, and never an address that was confirmed', async () => {
    const { auth, ana, first, row, users } = await asked()
    // Its owner confirmed it while the question waited.
    await (await auth.$context).internalAdapter.updateUser(first, { emailVerified: true })
    expect(await ana.question()).toBeNull()
    expect(await code(await ana.post('/google-address/new'))).toBe(ADDRESS_CODES.expired)
    expect(row(first)?.email).toBe('ana@example.com')
    expect(users()).toBe(1)
  })

  test('between Google and the choice: only the browser that started it, once, for 10 minutes', async () => {
    const { ana, browser, users } = await asked()
    const name = [...ana.jar.keys()].find((key) => key.includes('google_address')) ?? ''
    const cookie = ana.jar.get(name) ?? ''
    // A link holds nothing: another browser has no question.
    expect(await browser().question()).toBeNull()
    // A made-up or changed cookie isn't ours.
    const forged = browser()
    forged.jar.set(name, `made-up.${cookie.split('.')[1]}`)
    expect(await forged.question()).toBeNull()
    // Once: two answers at the same time make one account, and a kept cookie is worth nothing after.
    const twin = browser()
    twin.jar.set(name, cookie)
    const answers = await Promise.all([ana.post('/google-address/new'), twin.post('/google-address/new')])
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400])
    expect(users()).toBe(2)
    twin.jar.set(name, cookie)
    expect(await twin.question()).toBeNull()

    const late = await asked()
    try {
      setSystemTime(new Date(Date.now() + 11 * 60_000))
      expect(await late.ana.question()).toBeNull()
      expect(await code(await late.ana.post('/google-address/new'))).toBe(ADDRESS_CODES.expired)
    } finally {
      setSystemTime()
    }
  })

  test('between Google and the choice: another site cannot answer for them, or choose where they land', async () => {
    const { ana, first, row, browser } = await asked()
    expect((await ana.post('/google-address/new', {}, { origin: 'https://evil.example' })).status).toBe(403)
    expect(row(first)?.email).toBe('ana@example.com')
    const started = await browser().post('/sign-in/social', {
      provider: 'google',
      callbackURL: 'https://evil.example/',
      errorCallbackURL: '/sign-in',
    })
    expect(started.status).toBe(403)
  })

  test('an admin helping by address: the account says that its address is not confirmed', async () => {
    const { other, ana } = await asked()
    expect(await other.accounts.viewer()).toMatchObject({ email: 'ana@example.com', emailConfirmed: false })
    await ana.post('/google-address/new')
    expect(await ana.accounts.viewer()).toMatchObject({ email: 'ana@example.com', emailConfirmed: true })
  })
})

describe('when something goes wrong halfway (security review, 2026-12-22)', () => {
  type Adapter = { createSession: (...input: never[]) => Promise<unknown>; createAccount: (...input: never[]) => Promise<unknown> }

  test('no new account could be made: the address goes back, and nobody is told anything', async () => {
    const { auth, ana, other, first, row, browser, users } = await asked()
    const adapter = (await auth.$context).internalAdapter as unknown as { createUser: (...input: never[]) => Promise<unknown> }
    adapter.createUser = async () => null
    expect((await ana.post('/google-address/new')).status).toBe(401)
    expect(row(first)?.email).toBe('ana@example.com')
    expect(users()).toBe(1)
    expect(await other.accounts.addressNotice()).toBe(false)
    expect((await browser().signIn('ana@example.com')).status).toBe(200)
  })

  test('the new account was made but not signed in: the first is told, and its old address still opens it', async () => {
    const { auth, ana, other, first, browser } = await asked()
    const adapter = (await auth.$context).internalAdapter as unknown as Adapter
    const { createSession } = adapter
    adapter.createSession = async () => null
    expect((await ana.post('/google-address/new')).status).toBe(401)
    adapter.createSession = createSession
    expect(await other.accounts.addressNotice()).toBe(true)
    const later = browser()
    expect((await later.signIn('ana@example.com')).status).toBe(200)
    expect(await later.me()).toBe(first)
    // Google then signs in to the new account.
    const again = browser()
    expect((await again.google(ANA)).code).toBe('')
    expect(await again.me()).not.toBe(first)
  })

  test('that Google account was connected elsewhere meanwhile: the question is over, nothing moves', async () => {
    const { auth, ana, first, row, waysIn, browser } = await asked()
    const x = await browser().signUp('elsewhere', 'x@example.com')
    await (await auth.$context).internalAdapter.createAccount({ providerId: 'google', accountId: ANA.sub, userId: x })
    for (const [path, body] of [
      ['/google-address/new', {}],
      ['/google-address/connect', { password: PASSWORD }],
    ] as const)
      expect(await code(await ana.post(path, body))).toBe(ADDRESS_CODES.expired)
    expect(row(first)).toMatchObject({ email: 'ana@example.com', emailVerified: 0 })
    expect(waysIn(first)).toEqual(['credential'])
    expect(await ana.me()).toBeNull()
  })

  test('"yes" and "no" at once from two browsers: only one happens, whole', async () => {
    const { ana, first, row, waysIn, users, browser } = await asked()
    const twin = browser()
    await twin.google(ANA)
    const [yes, no] = await Promise.all([ana.post('/google-address/connect', { password: PASSWORD }), twin.post('/google-address/new')])
    expect([yes.status, no.status].filter((status) => status === 200)).toHaveLength(1)
    if (yes.status === 200) {
      expect(row(first)).toMatchObject({ email: 'ana@example.com', emailVerified: 1 })
      expect(waysIn(first)).toEqual(['credential', 'google'])
      expect(users()).toBe(1)
    } else {
      expect(row(first)?.emailVerified).toBe(0)
      expect(waysIn(first)).toEqual(['credential'])
      expect(users()).toBe(2)
    }
  })

  test('"no" twice at once from two browsers: one new account, and the first is still told and still gets in', async () => {
    const { ana, other, first, users, browser } = await asked()
    const twin = browser()
    await twin.google(ANA)
    const answers = await Promise.all([ana.post('/google-address/new'), twin.post('/google-address/new')])
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1)
    expect(users()).toBe(2)
    expect(await other.accounts.addressNotice()).toBe(true)
    const later = browser()
    expect((await later.signIn('ana@example.com')).status).toBe(200)
    expect(await later.me()).toBe(first)
  })

  test('"no" fails and gives the address back, then another "no" wins: the first is still told and still gets in', async () => {
    const { auth, ana, other, first, users, browser } = await asked()
    const twin = browser()
    await twin.google(ANA)
    const context = (await auth.$context) as unknown as {
      internalAdapter: { createUser: (...input: never[]) => Promise<unknown> }
      adapter: { update: (input: { model: string; update: Record<string, unknown> }) => Promise<unknown> }
    }
    const { createUser } = context.internalAdapter
    const { update } = context.adapter
    context.internalAdapter.createUser = async () => null
    context.adapter.update = async (input) => {
      const done = await update(input)
      // The address has just gone back: the other browser answers before the first has finished failing.
      if (input.model === 'user' && input.update.email === 'ana@example.com') {
        context.adapter.update = update
        context.internalAdapter.createUser = createUser
        expect((await twin.post('/google-address/new')).status).toBe(200)
      }
      return done
    }
    expect((await ana.post('/google-address/new')).status).toBe(401)
    expect(users()).toBe(2)
    expect(await other.accounts.addressNotice()).toBe(true)
    const later = browser()
    expect((await later.signIn('ana@example.com')).status).toBe(200)
    expect(await later.me()).toBe(first)
  })

  test('"no" wins while another "no" is under way, whose notes then fail: the first is still told and still gets in', async () => {
    const { auth, ana, other, first, browser } = await asked()
    const twin = browser()
    await twin.google(ANA)
    const { adapter, internalAdapter } = await auth.$context
    const { create } = adapter
    const { consumeVerificationValue } = internalAdapter
    internalAdapter.consumeVerificationValue = async (identifier) => {
      const spent = await consumeVerificationValue(identifier)
      internalAdapter.consumeVerificationValue = consumeVerificationValue
      expect((await twin.post('/google-address/new')).status).toBe(200)
      adapter.create = async (input) => {
        if (input.model === 'verification') throw new Error('disk full')
        return create(input)
      }
      return spent
    }
    expect((await ana.post('/google-address/new')).status).toBe(500)
    adapter.create = create
    expect(await other.accounts.addressNotice()).toBe(true)
    const later = browser()
    expect((await later.signIn('ana@example.com')).status).toBe(200)
    expect(await later.me()).toBe(first)
  })

  test('"yes" can’t end the other sessions: the address stays unconfirmed', async () => {
    const { auth, ana, first, row, waysIn } = await asked()
    const { internalAdapter } = await auth.$context
    internalAdapter.deleteUserSessions = async () => {
      throw new Error('disk full')
    }
    expect((await ana.post('/google-address/connect', { password: PASSWORD })).status).toBe(500)
    expect(row(first)?.emailVerified).toBe(0)
    expect(waysIn(first)).toEqual(['credential'])
  })

  test('any answers at once, with one database error anywhere: one account has the address, and the first owner is told and gets in', async () => {
    const answer = fc.record({ yes: fc.boolean(), wait: fc.nat(6) })
    await fc.assert(
      fc.asyncProperty(fc.array(answer, { minLength: 2, maxLength: 3 }), fc.nat(60), async (answers, faultAt) => {
        const { auth, db, other, first, row, browser } = await asked()
        const browsers = await Promise.all(
          answers.map(async (how) => {
            const one = browser()
            await one.google(ANA)
            return { ...how, one }
          }),
        )
        const { adapter } = await auth.$context
        let calls = 0
        let on = true
        for (const name of ['create', 'findOne', 'findMany', 'update', 'updateMany', 'delete', 'deleteMany'] as const) {
          const real: (...args: never[]) => Promise<unknown> = adapter[name]
          Object.assign(adapter, {
            [name]: async (...args: never[]) => {
              if (on && calls++ === faultAt) throw new Error('disk full')
              const result = await real(...args)
              if (on) await Bun.sleep(Math.random())
              return result
            },
          })
        }
        const statuses = await Promise.all(
          browsers.map(async ({ yes, wait, one }) => {
            await Bun.sleep(wait)
            return (await one.post(`/google-address/${yes ? 'connect' : 'new'}`, yes ? { password: PASSWORD } : undefined)).status
          }),
        )
        on = false
        expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(1)
        expect(db.query("select 1 from user where email = 'ana@example.com'").all()).toHaveLength(1)
        const moved = row(first)?.email !== 'ana@example.com'
        if (moved) {
          expect(await other.accounts.addressNotice()).toBe(true)
          const later = browser()
          expect((await later.signIn('ana@example.com')).status).toBe(200)
          expect(await later.me()).toBe(first)
        } else if (row(first)?.emailVerified === 1) {
          // Confirmed: whoever was signed in before is out
          expect(await other.me()).toBeFalsy()
        }
      }),
      { numRuns: 60, endOnFailure: true },
    )
  }, 120_000)

  test('"no" lands while "yes" is being checked: "yes" is refused and connects nothing', async () => {
    const { auth, ana, first, row, waysIn, browser } = await asked()
    const twin = browser()
    await twin.google(ANA)
    const context = (await auth.$context) as unknown as { internalAdapter: { consumeVerificationValue: (id: string) => Promise<unknown> } }
    const consume = context.internalAdapter.consumeVerificationValue
    // Right after "yes" passed its checks and spent its question.
    context.internalAdapter.consumeVerificationValue = async (id) => {
      context.internalAdapter.consumeVerificationValue = consume
      const spent = await consume(id)
      expect((await twin.post('/google-address/new')).status).toBe(200)
      return spent
    }
    expect(await code(await ana.post('/google-address/connect', { password: PASSWORD }))).toBe(ADDRESS_CODES.expired)
    expect(row(first)?.emailVerified).toBe(0)
    expect(waysIn(first)).toEqual(['credential'])
    expect(await ana.me()).toBeNull()
  })

  test('the address moved to another account after the question: neither account’s "yes" connects anything, and "no" moves nothing', async () => {
    const answers = {
      'the password of the account it was about': { password: PASSWORD },
      'the password of the account that has it now': { password: 'the second one’s password' },
      'a sign-in to the account it was about': 'first',
      'a sign-in to the account that has it now': 'second',
      no: null,
    } as const
    for (const [how, answer] of Object.entries(answers)) {
      const { auth, ana, browser, db, first, row, users, waysIn } = await asked()
      const second = await browser('198.51.100.8').signUp('second', 'second@example.com')
      const { password } = await auth.$context
      db.run("UPDATE account SET password = ? WHERE userId = ? AND providerId = 'credential'", [
        await password.hash('the second one’s password'),
        second,
      ])
      db.run("UPDATE user SET email = 'moved@example.com' WHERE id = ?", [first])
      db.run('UPDATE user SET email = ? WHERE id = ?', [ANA.email, second])
      if (typeof answer === 'string')
        expect((await ana.signIn(answer, answer === 'first' ? PASSWORD : 'the second one’s password')).status, how).toBe(200)
      const before = [users(), row(first), row(second)]
      const got =
        answer === null
          ? await ana.post('/google-address/new')
          : await ana.post('/google-address/connect', typeof answer === 'string' ? {} : answer)
      expect(await code(got), how).toBe(ADDRESS_CODES.expired)
      expect([users(), row(first), row(second)], how).toEqual(before)
      for (const id of [first, second]) expect(waysIn(id), how).toEqual(['credential'])
      expect(row(second), how).toMatchObject({ email: ANA.email, emailVerified: 0 })
    }
  })

  test('a suspension that is over does not hold anyone back', async () => {
    const { ana, first, db } = await asked()
    db.run('update user set banned = 1, banExpires = ? where id = ?', [new Date(Date.now() - 1000).toISOString(), first])
    expect((await ana.post('/google-address/connect', { password: PASSWORD })).status).toBe(200)
    expect(await ana.me()).toBe(first)
  })

  test('the question never sends anyone to another site', async () => {
    const app = await setup()
    await app.browser().signUp('first', 'ana@example.com')
    const ana = app.browser()
    await ana.google(ANA, { callbackURL: '/', errorCallbackURL: '/.//evil.example' })
    expect(await ana.question()).toBeNull()
  })
})

describe('in a phone app', () => {
  /** Somebody typed ana@example.com on the account "first"; Ana then uses Google's sheet in the app. */
  async function phoneAsked(options: Setup = {}) {
    const app = await setup({ ask: { phone: true }, opened: false, ...options })
    const other = app.browser('198.51.100.7')
    const first = await other.signUp('first', 'ana@example.com')
    return { ...app, other, first, ...phone(app) }
  }
  /** The kit's own client, on a phone that keeps cookies as React Native does. */
  function phone(app: Awaited<ReturnType<typeof setup>>) {
    const device = app.browser('203.0.113.9')
    const kept = new Map<string, string>()
    const send = async (input: string | URL | Request, init?: RequestInit) => {
      const { pathname } = new URL(String(input))
      const path = pathname.replace('/api/auth', '')
      const extra = Object.fromEntries(new Headers(init?.headers))
      const answer = await (init?.method === 'POST' ? device.post(path, JSON.parse(String(init.body ?? '{}')), extra) : device.get(path))
      statuses.push(answer.status)
      // Who it is comes from the app's token alone, never from a cookie left on the phone
      for (const name of [...device.jar.keys()]) if (/session/.test(name)) device.jar.delete(name)
      return answer
    }
    const statuses: number[] = []
    const signedIn: boolean[] = []
    const mobile: MobileAuth<string> = createMobileAuth<string>({
      origin: SITE,
      tokenKey: 'example.session',
      storage: {
        getItemAsync: async (key) => kept.get(key) ?? null,
        setItemAsync: async (key, value) => void kept.set(key, value),
        deleteItemAsync: async (key) => void kept.delete(key),
      },
      fetchMe: async () => {
        const session = await app.auth.api.getSession({ headers: new Headers(mobile.authHeaders()) })
        if (!session) throw new Error('UNAUTHORIZED')
        return session.user.id
      },
      onSignedIn: async (first) => void signedIn.push(first),
      fetch: Object.assign(send, { preconnect: realFetch.preconnect }),
    })
    return { mobile, device, kept, signedIn, statuses }
  }
  const sheet = async (mobile: ReturnType<typeof phone>['mobile'], user = ANA, options: { key?: CryptoKey; askAddress?: boolean } = {}) => {
    const asked = await mobile.googleNonce()
    const nonce = asked.ok ? asked.nonce : ''
    return mobile.signInWithGoogle(await idToken(user, { ...options, nonce }), { nonce, askAddress: options.askAddress ?? true })
  }
  /** A passkey that opens this account: Better Auth's own answer to one, without a device. */
  const passkeyOf = (device: ReturnType<typeof phone>['device'], login: string) => {
    const real = device.post
    device.post = async (path, body, extra) => (path === '/passkey/verify-authentication' ? device.signIn(login) : real(path, body, extra))
    return { get: async () => ({ id: 'x' }), create: async () => null } as unknown as PasskeysModule
  }

  test('asks, and changes nothing; "yes" with the password connects Google and signs the phone in', async () => {
    const { mobile, other, first, row, waysIn, users, kept, signedIn } = await phoneAsked()
    expect(await sheet(mobile)).toEqual({ ok: false, code: ADDRESS_CODES.inUse })
    expect([kept.size, users(), row(first)?.emailVerified, waysIn(first)]).toEqual([0, 1, 0, ['credential']])
    expect(await mobile.googleAddress()).toEqual({ email: 'ana@example.com', canCreate: true })
    expect(await mobile.connectGoogleAddress({ password: 'not the password' })).toEqual({ ok: false, code: 'INVALID_PASSWORD' })
    expect(kept.size).toBe(0)
    expect(await mobile.connectGoogleAddress({ password: PASSWORD })).toEqual({ ok: true })
    expect(mobile.getSession()).toEqual({ status: 'in', user: first })
    expect([signedIn, row(first)?.emailVerified, waysIn(first)]).toEqual([[true], 1, ['credential', 'google']])
    expect(await other.me()).toBeNull()
    expect(await mobile.googleAddress()).toBeNull()
    // From now on Google opens it at once
    expect(await sheet(mobile)).toEqual({ ok: true })
  })

  test('"yes" with a passkey: only the session it ends with is the app’s, and another account’s is refused and ended', async () => {
    const asked = await phoneAsked()
    const { mobile, device, first, kept, signedIn, db } = asked
    const sessions = () =>
      db
        .query<{ u: string }, []>('select userId as u from session')
        .all()
        .map(({ u }) => u)
    const stranger = await asked.other.signUp('stranger', 'stranger@example.com')
    const before = sessions().length
    expect(await sheet(mobile)).toMatchObject({ code: ADDRESS_CODES.inUse })
    expect(await mobile.connectGoogleAddress({ passkeys: passkeyOf(device, 'stranger') })).toEqual({
      ok: false,
      code: ADDRESS_CODES.otherAccount,
    })
    expect([kept.size, signedIn, mobile.getSession().status, sessions().length]).toEqual([0, [], 'loading', before])
    expect(sessions()).toContain(stranger)
    expect(await mobile.connectGoogleAddress({ passkeys: passkeyOf(device, 'first') })).toEqual({ ok: true })
    expect(mobile.getSession()).toEqual({ status: 'in', user: first })
    expect([signedIn, sessions().filter((user) => user === first)]).toEqual([[true], [first]])
  })

  test("a passkey's session ends with a refusal: that account already has another Google account", async () => {
    const { mobile, device, db, first, kept } = await phoneAsked()
    db.run("insert into account (id, accountId, providerId, userId, createdAt, updatedAt) values ('g', 'g-other', 'google', ?, 0, 0)", [
      first,
    ])
    const sessions = () => db.query('select 1 from session').all().length
    const before = sessions()
    await sheet(mobile)
    expect(await mobile.connectGoogleAddress({ passkeys: passkeyOf(device, 'first') })).toEqual({
      ok: false,
      code: 'GOOGLE_ALREADY_CONNECTED',
    })
    expect([sessions(), kept.size]).toEqual([before, 0])
  })

  test('"no": a new account gets the address, and the first keeps the rest', async () => {
    const { mobile, other, first, row, users } = await phoneAsked()
    await sheet(mobile)
    expect(await mobile.newGoogleAddressAccount()).toEqual({ ok: true })
    const session = mobile.getSession()
    expect(session.status === 'in' && row(session.user)?.email).toBe('ana@example.com')
    expect([users(), await other.me()]).toEqual([2, first])
    expect(await mobile.newGoogleAddressAccount()).toEqual({ ok: false, code: ADDRESS_CODES.expired })
  })

  test('an app that doesn’t ask, and a server that doesn’t allow it, refuse as always, and keep nothing', async () => {
    const old = await phoneAsked()
    expect(await old.mobile.signInWithGoogle(await idToken(ANA))).toEqual({ ok: false, code: ACCOUNT_NOT_LINKED })
    expect(await sheet(old.mobile, ANA, { askAddress: false })).toEqual({ ok: false, code: ACCOUNT_NOT_LINKED })
    // A token without a nonce could be one that someone got hold of
    expect(await old.mobile.signInWithGoogle(await idToken(ANA), { askAddress: true })).toEqual({ ok: false, code: ACCOUNT_NOT_LINKED })
    expect(old.statuses.filter((status) => status !== 200)).toEqual([401, 401, 401])
    const closed = await phoneAsked({ ask: true })
    expect(await sheet(closed.mobile)).toEqual({ ok: false, code: ACCOUNT_NOT_LINKED })
    expect((await closed.device.get('/google-address')).status).toBe(404)
    for (const path of ['connect', 'new'])
      expect((await closed.device.post(`/google-address/${path}`, { password: PASSWORD })).status).toBe(404)
    for (const { db } of [old, closed])
      expect(db.query("select 1 from verification where identifier like 'google-address:%'").all()).toEqual([])
  })

  test('a token Google didn’t sign, or an address it didn’t confirm, asks nothing', async () => {
    const { mobile, device, db } = await phoneAsked()
    expect(await sheet(mobile, ANA, { key: (await generateKeyPair('RS256')).privateKey })).not.toMatchObject({ code: ADDRESS_CODES.inUse })
    expect(await sheet(mobile, { ...ANA, verified: false })).not.toMatchObject({ code: ADDRESS_CODES.inUse })
    // Another way in than Google, and no token at all
    await device.post('/sign-in/social', { provider: 'google' }, { [ASK_ADDRESS_HEADER]: '1' })
    expect(await mobile.googleAddress()).toBeNull()
    expect(db.query("select 1 from verification where identifier like 'google-address:%'").all()).toEqual([])
  })

  test('a confirmed address is never up for the question', async () => {
    const { mobile, db, first } = await phoneAsked()
    db.run('update user set emailVerified = 1 where id = ?', [first])
    db.run('delete from account where userId = ?', [first])
    expect(await sheet(mobile)).toEqual({ ok: true })
    expect(await mobile.googleAddress()).toBeNull()
  })
})

describe('sign-up without an address', () => {
  test('one sent anyway is dropped, and says nothing about who has it', async () => {
    const { browser, row } = await setup({ signUpEmail: 'none' })
    const ids = [await browser().signUp('ana', 'ana@example.com'), await browser().signUp('bob', 'ana@example.com')]
    for (const id of ids) expect(row(id)?.email).toEndWith('@users.invalid')
    // Google then makes its account without any question.
    expect((await browser().google(ANA)).code).toBe('')
  })

  test('accounts that already have an address keep signing in with it', async () => {
    const { browser, db } = await setup({ signUpEmail: 'none' })
    const id = await browser().signUp('ana', 'x@users.invalid')
    db.run('update user set email = ? where id = ?', ['ana@example.com', id])
    const later = browser()
    expect((await later.signIn('ana@example.com')).status).toBe(200)
    expect(await later.me()).toBe(id)
  })
})
