/**
 * Which pages may use the sign-in, on a real Better Auth: a live site refuses pages on the visitor's own computer, and a local server
 * (development, or a production build under browser tests) works with no setting. The settings are the same in both: only the address
 * that the request came to differs, as it does for an app.
 */
import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { type BetterAuthPlugin, betterAuth } from 'better-auth'
import { createAuthEndpoint } from 'better-auth/api'
import { getMigrations } from 'better-auth/db/migration'
import { authSettings, standardAuthOptions } from '../auth'

const SITE = 'https://app.example.com'
const PASSWORD = 'correct horse battery'

async function app(more: { plugins?: BetterAuthPlugin[]; openPaths?: string[]; trustedOrigins?: string[] } = {}) {
  const { trustedOrigins, ...input } = more
  const standard = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1', GOOGLE_CLIENT_ID: 'web', GOOGLE_CLIENT_SECRET: 'only-for-tests' }),
    database: new Database(':memory:'),
    admin: { defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set(),
    usernameFallback: 'member',
    localOrigins: ['http://localhost:5173'],
    androidCertSha256: ['00:01'],
    ...input,
  })
  const options = {
    ...standard,
    // Better Auth leaves these checks out when it runs in a test
    advanced: { ...standard.advanced, disableOriginCheck: false, disableCSRFCheck: false },
    ...(trustedOrigins ? { trustedOrigins } : {}),
  }
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const post = (to: string, path: string, headers: Record<string, string>, body: unknown = {}) =>
    auth.handler(
      new Request(`${to}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', host: new URL(to).host, ...headers },
        body: JSON.stringify(body),
      }),
    )
  let people = 0
  /** Signed in at this address, as a browser is. */
  const signedIn = async (to: string, page = to) => {
    const username = `ana${people++}`
    const answer = await post(
      to,
      '/sign-up/email',
      { origin: page },
      { name: 'Ana', username, email: `${username}@example.com`, password: PASSWORD },
    )
    expect(answer.status).toBe(200)
    return answer.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; ')
  }
  /** Signing out is a change that a cookie is enough for. */
  const from = async (to: string, origin: string, page = to) =>
    (await post(to, '/sign-out', { origin, cookie: await signedIn(to, page) })).status
  /** Where Google sends people afterwards. */
  const backTo = async (to: string, callbackURL: string) =>
    (await post(to, '/sign-in/social', { origin: to }, { provider: 'google', callbackURL })).status
  return { auth, post, signedIn, from, backTo }
}

const LOCAL = ['http://localhost:3000', 'https://localhost:5173', 'http://localhost', 'http://127.0.0.1:3000', 'https://127.0.0.1:8443']
const FOREIGN = ['https://evil.example', 'https://app.example.com.evil.example', 'http://localhost.evil.example']

test('a live site answers its own pages, and refuses local and foreign ones', async () => {
  const { from, backTo } = await app()
  expect(await from(SITE, SITE)).toBe(200)
  expect(await backTo(SITE, '/lists')).toBe(200)
  expect(await backTo(SITE, `${SITE}/lists`)).toBe(200)
  for (const origin of [...LOCAL, ...FOREIGN]) {
    expect({ origin, status: await from(SITE, origin) }).toEqual({ origin, status: 403 })
    expect({ origin, status: await backTo(SITE, `${origin}/lists`) }).toEqual({ origin, status: 403 })
  }
})

test('so does one that is reached under a name it doesn’t know, or over http behind a proxy', async () => {
  const { from } = await app()
  for (const to of ['http://app.example.com', 'https://preview.example.net', 'http://10.0.0.5:3000']) {
    expect({ to, status: await from(to, SITE, SITE) }).toEqual({ to, status: 200 })
    for (const origin of LOCAL) expect({ to, origin, status: await from(to, origin, SITE) }).toEqual({ to, origin, status: 403 })
  }
})

test('a local server works on any port with the same settings', async () => {
  const { from, backTo } = await app()
  for (const to of ['http://localhost:5173', 'http://127.0.0.1:3100', 'http://localhost:4173']) {
    expect({ to, status: await from(to, to) }).toEqual({ to, status: 200 })
    expect({ to, status: await backTo(to, `${to}/lists`) }).toEqual({ to, status: 200 })
    for (const origin of FOREIGN) expect({ to, origin, status: await from(to, origin) }).toEqual({ to, origin, status: 403 })
  }
})

test('requests at the same moment don’t share what is allowed', async () => {
  const { from } = await app()
  const local = 'http://localhost:5173'
  const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? from(local, local) : from(SITE, local))))
  expect(answers).toEqual(answers.map((_, i) => (i % 2 ? 200 : 403)))
})

test('a phone app passes: with the site’s origin, and with its own when the app lists it', async () => {
  const { from, backTo, post } = await app({ trustedOrigins: ['example-app://', 'capacitor://localhost', 'exp://localhost:8081'] })
  for (const origin of ['example-app://', 'capacitor://localhost', 'exp://localhost:8081']) expect(await from(SITE, origin)).toBe(200)
  expect(await from(SITE, 'http://localhost:8081')).toBe(403)
  expect(await backTo(SITE, 'example-app://account')).toBe(200)
  expect(await from(SITE, 'other-app://')).toBe(403)
  const login = { username: 'ana9', password: PASSWORD }
  await post(SITE, '/sign-up/email', { origin: SITE }, { name: 'Ana', email: 'ana9@example.com', ...login })
  // No cookie: it holds a token
  const answer = await post(SITE, '/sign-in/username', { origin: SITE }, login)
  expect(answer.headers.get('set-auth-token')).toBeTruthy()
})

test('a plugin after it sees the site’s origins only', async () => {
  let seen: string[] = []
  const { auth } = await app({
    openPaths: ['/seen'],
    plugins: [
      {
        id: 'seen',
        endpoints: { seen: createAuthEndpoint('/seen', { method: 'GET' }, async (ctx) => ctx.json((seen = ctx.context.trustedOrigins))) },
      },
    ],
  })
  await auth.handler(new Request(`${SITE}/api/auth/seen`, { headers: { host: 'app.example.com' } }))
  expect(seen.length).toBeGreaterThan(0)
  expect(seen.filter((origin) => !origin.endsWith('//app.example.com'))).toEqual([])
})
