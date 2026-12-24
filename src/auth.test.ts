import { describe, expect, mock, spyOn, test } from 'bun:test'
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import {
  afterAccountSaved,
  androidOrigin,
  asPublicRequest,
  assetLinks,
  authSettings,
  counterRateLimit,
  memoryRateLimit,
  freeUsername,
  googleProvider,
  passkeyOrigins,
  pictureFromIdToken,
  roleForNewUser,
  standardAuthOptions,
  toAuthUser,
  trustedBaseUrl,
  type CounterStore,
} from './auth'
import { countIn } from './auth/count-in'
import { defineRoles } from './auth/rules'

describe('authSettings', () => {
  test('needs a secret, except on the E2E test server', () => {
    expect(() => authSettings({})).toThrow('BETTER_AUTH_SECRET')
    expect(authSettings({ E2E: '1' }).secret.length).toBeGreaterThanOrEqual(32)
    expect(authSettings({ E2E: '1' }).rateLimit).toBe(false)
  })

  test('E2E=1 is refused on a production server that listens beyond this machine', () => {
    expect(() => authSettings({ E2E: '1', NODE_ENV: 'production' })).toThrow('E2E=1')
    expect(() => authSettings({ E2E: '1', NODE_ENV: 'production', HOST: '0.0.0.0' })).toThrow('E2E=1')
    expect(() => authSettings({ E2E: '1', NODE_ENV: 'production', BETTER_AUTH_SECRET: 's'.repeat(32) })).toThrow('E2E=1')
  })

  test('an E2E server running a production build on 127.0.0.1 is fine', () => {
    expect(authSettings({ E2E: '1', NODE_ENV: 'production', HOST: '127.0.0.1' }).rateLimit).toBe(false)
  })

  test('reads sign-up, the first admins and Google', () => {
    const settings = authSettings({
      BETTER_AUTH_SECRET: 's'.repeat(32),
      SIGN_UP: 'off',
      ADMIN_EMAILS: ' Ana@Example.com, ,ben@example.com',
      GOOGLE_CLIENT_ID: 'web',
      GOOGLE_CLIENT_SECRET: 'shh',
      GOOGLE_MOBILE_CLIENT_IDS: 'android, ios',
    })
    expect(settings.signUp).toBe(false)
    expect(settings.rateLimit).toBe(true)
    expect(settings.adminEmails).toEqual(['ana@example.com', 'ben@example.com'])
    expect(settings.google).toEqual({ clientId: ['web', 'android', 'ios'], clientSecret: 'shh' })
  })

  test('Google is off unless both keys are set', () => {
    expect(authSettings({ BETTER_AUTH_SECRET: 's', GOOGLE_CLIENT_ID: 'web' }).google).toBeNull()
  })
})

test('roleForNewUser: the first admins come from ADMIN_EMAILS, confirmed addresses only', () => {
  expect(roleForNewUser({ email: ' ANA@example.com', emailVerified: true }, ['ana@example.com'], 'user', 'admin')).toBe('admin')
  expect(roleForNewUser({ email: 'ana@example.com', emailVerified: false }, ['ana@example.com'], 'user', 'admin')).toBe('user')
  expect(roleForNewUser({ email: 'ana@example.com' }, ['ana@example.com'], 'user', 'admin')).toBe('user')
  expect(roleForNewUser({ email: 'ben@example.com', emailVerified: true }, ['ana@example.com'], 'user', 'admin')).toBe('user')
})

test('trustedBaseUrl: only the site and local hosts', () => {
  expect(trustedBaseUrl('https://app.example.com')).toEqual({
    allowedHosts: ['app.example.com', 'localhost:*', '127.0.0.1:*'],
    protocol: 'auto',
    fallback: 'https://app.example.com',
  })
})

describe('Android', () => {
  test("a certificate's SHA-256 becomes Android's WebAuthn origin (base64url, no padding)", () => {
    const hex = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase()).join(':')
    expect(androidOrigin(hex)).toBe('android:apk-key-hash:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8')
  })

  test('asset links cover app links and passkeys, for the package given', () => {
    const [statement] = assetLinks('com.example.app', ['AA:BB'])
    expect(statement?.relation).toEqual(['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'])
    expect(statement?.target).toEqual({ namespace: 'android_app', package_name: 'com.example.app', sha256_cert_fingerprints: ['AA:BB'] })
  })

  test('passkeyOrigins: the site, local origins and the app', () => {
    expect(passkeyOrigins('https://app.example.com/', { local: ['http://localhost:5173'], androidCertSha256: ['00:01'] })).toEqual([
      'https://app.example.com',
      'http://localhost:5173',
      'android:apk-key-hash:AAE',
    ])
  })
})

describe('counterRateLimit', () => {
  const memory = (): CounterStore => {
    const counts = new Map<string, number>()
    return { incr: async (key) => counts.set(key, (counts.get(key) ?? 0) + 1).get(key)! }
  }

  test('allows up to max per window, then says when to retry', async () => {
    let now = 120_000
    const store = memory()
    const limit = counterRateLimit(
      () => store,
      () => now,
    )
    const rule = { window: 60, max: 2 }
    expect((await limit.consume('ip:1', rule)).allowed).toBe(true)
    expect((await limit.consume('ip:1', rule)).allowed).toBe(true)
    now += 15_000
    expect(await limit.consume('ip:1', rule)).toEqual({ allowed: false, retryAfter: 45 })
    expect((await limit.consume('ip:2', rule)).allowed).toBe(true)
    now = 180_000
    expect((await limit.consume('ip:1', rule)).allowed).toBe(true)
  })

  test('counts in memory when the store is down, so the limit still holds', async () => {
    const down: CounterStore = { incr: () => Promise.reject(new Error('down')) }
    const warn = console.warn
    console.warn = () => {}
    try {
      const limit = counterRateLimit(() => down)
      const rule = { window: 60, max: 1 }
      expect(await limit.consume('ip:1', rule)).toEqual({ allowed: true, retryAfter: null })
      expect((await limit.consume('ip:1', rule)).allowed).toBe(false)
      expect((await limit.consume('ip:2', rule)).allowed).toBe(true)
    } finally {
      console.warn = warn
    }
  })
})

test('counterRateLimit: a store that never answers holds a sign-in for two seconds, then this server counts', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const consume = countIn(
      () => ({ incr: () => new Promise(() => {}) }),
      () => 0,
      memoryRateLimit(() => 0),
    )
    const rule = { window: 60, max: 1 }
    const answers = await Effect.runPromise(
      Effect.gen(function* () {
        const first = yield* Effect.forkChild(consume('ip:1', rule), { startImmediately: true })
        yield* TestClock.adjust('1999 millis')
        const early = first.pollUnsafe()
        yield* TestClock.adjust('1 millis')
        const allowed = yield* Fiber.join(first)
        const second = yield* Effect.forkChild(consume('ip:1', rule), { startImmediately: true })
        yield* TestClock.adjust('2 seconds')
        return { early, allowed, second: yield* Fiber.join(second) }
      }).pipe(Effect.provide(TestClock.layer())),
    )
    expect(answers).toEqual({ early: undefined, allowed: { allowed: true, retryAfter: null }, second: { allowed: false, retryAfter: 60 } })
    expect(warn).toHaveBeenCalledTimes(2)
    // Text, never the error itself: a client may hang its command on it
    expect(warn.mock.calls[0]).toEqual(['auth rate limit: store unavailable, counting in memory', 'Error: no answer in time'])
  } finally {
    warn.mockRestore()
  }
})

describe('memoryRateLimit', () => {
  test('a fixed window per key, and the oldest key goes past maxKeys', async () => {
    let now = 0
    const limit = memoryRateLimit(() => now, 2)
    const rule = { window: 10, max: 1 }
    expect((await limit.consume('a', rule)).allowed).toBe(true)
    expect(await limit.consume('a', rule)).toEqual({ allowed: false, retryAfter: 10 })
    await limit.consume('b', rule)
    await limit.consume('c', rule) // 'a' is dropped
    expect((await limit.consume('a', rule)).allowed).toBe(true)
    now = 10_000
    expect((await limit.consume('c', rule)).allowed).toBe(true)
  })
})

test('googleProvider: closing sign-up closes it for Google', () => {
  expect(googleProvider({ clientId: ['web'], clientSecret: 's' }, { signUp: false })).toEqual({
    clientId: ['web'],
    clientSecret: 's',
    disableImplicitSignUp: true,
    prompt: 'select_account',
  })
})

describe('freeUsername', () => {
  const nobody = async () => new Set<string>()
  test('takes the name when nobody has it', async () => {
    expect(await freeUsername('Marie-Ève Côté', nobody, 'member')).toBe('marieevecote')
  })
  test('adds a short number only when the name is taken', async () => {
    expect(await freeUsername('Marie Dupont', async () => new Set(['mariedupont']), 'member')).toMatch(/^mariedupont\d{2}$/)
  })
  test('a name under 3 letters gets a number', async () => {
    expect(await freeUsername('Bo', nobody, 'member')).toMatch(/^bo\d{2}$/)
  })
  test('nothing to use, or a reserved word: the neutral word and a number', async () => {
    for (const name of [null, '李小龙', 'jo.smith@example.com', 'Admin', 'Sup port', 'Cinetta'])
      expect(await freeUsername(name, nobody, 'member', ['cinetta'])).toMatch(/^member\d{2}$/)
  })
  test('still gives a valid name when every candidate is taken', async () => {
    const taken = mock(async (candidates: string[]) => new Set(candidates))
    expect(await freeUsername('Marie', taken, 'member')).toMatch(/^marie[0-9a-f]{12}$/)
    expect(taken).toHaveBeenCalledTimes(3)
    expect(await freeUsername('A'.repeat(60), taken, 'member')).toHaveLength(30)
  })
})

describe('Google joining an account', () => {
  const adapter = (providers: string[], image: string | null = null) => ({
    findAccounts: mock(async () => providers.map((providerId) => ({ providerId }))),
    deleteUserSessions: mock(async () => undefined),
    findSession: mock(async () => null),
    findUserById: mock(async () => ({ image })),
    updateUser: mock(async () => undefined),
  })
  const token = (claims: object) => `h.${btoa(JSON.stringify(claims)).replaceAll('=', '')}.s`
  const PIC = 'https://lh3.googleusercontent.com/a/abc'

  test('takes Google’s picture only when the account has none', async () => {
    const bare = adapter(['credential', 'google'])
    await afterAccountSaved({ providerId: 'google', userId: 'u1', idToken: token({ picture: PIC }) }, bare)
    expect(bare.updateUser).toHaveBeenCalledWith('u1', { image: PIC })
    const pictured = adapter(['credential', 'google'], 'https://example.com/me.png')
    await afterAccountSaved({ providerId: 'google', userId: 'u1', idToken: token({ picture: PIC }) }, pictured)
    expect(pictured.updateUser).not.toHaveBeenCalled()
  })

  test('reads only an https picture of a sane length', () => {
    expect(pictureFromIdToken(token({ picture: PIC }))).toBe(PIC)
    expect(pictureFromIdToken(token({ picture: 'javascript:alert(1)' }))).toBeNull()
    expect(pictureFromIdToken(token({ picture: `https://example.com/${'a'.repeat(2000)}` }))).toBeNull()
    expect(pictureFromIdToken('not-a-token')).toBeNull()
    expect(pictureFromIdToken(null)).toBeNull()
  })

  test('connected by the signed-in owner: every session stays', async () => {
    const linked = adapter(['credential', 'google'])
    expect(await afterAccountSaved({ providerId: 'google', userId: 'u1' }, linked, 'u1')).toBe(true)
    expect(linked.deleteUserSessions).not.toHaveBeenCalled()
  })

  test('signed in as someone else is a join, not a connection: every session ends', async () => {
    const joined = adapter(['credential', 'google'])
    expect(await afterAccountSaved({ providerId: 'google', userId: 'u1' }, joined, 'someone-else')).toBe(true)
    expect(joined.deleteUserSessions).toHaveBeenCalledWith('u1')
  })

  test('a Google sign-in that joins ends every session; new Google accounts and passwords are left alone', async () => {
    const joined = adapter(['credential', 'google'])
    expect(await afterAccountSaved({ providerId: 'google', userId: 'u1' }, joined)).toBe(true)
    expect(joined.deleteUserSessions).toHaveBeenCalledWith('u1')
    const fresh = adapter(['google'])
    expect(await afterAccountSaved({ providerId: 'google', userId: 'u1' }, fresh)).toBe(false)
    expect(fresh.deleteUserSessions).not.toHaveBeenCalled()
    const password = adapter(['credential'])
    expect(await afterAccountSaved({ providerId: 'credential', userId: 'u1' }, password)).toBe(false)
    expect(password.findAccounts).not.toHaveBeenCalled()
  })
})

test('asPublicRequest gives the site its https back, and leaves other hosts alone', () => {
  const site = 'https://app.example.com'
  expect(asPublicRequest(new Request('http://app.example.com/api/auth/callback/google?code=1'), site).url).toBe(
    'https://app.example.com/api/auth/callback/google?code=1',
  )
  const local = new Request('http://localhost:5173/x')
  expect(asPublicRequest(local, site)).toBe(local)
})

test('toAuthUser: the display username, no placeholder email, no suspended account', () => {
  const { roleOf } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
  const user = { id: '1', name: 'Ana', email: 'x@users.invalid', username: 'ana', displayUsername: 'Ana', role: 'user,admin' }
  expect(toAuthUser(user, roleOf)).toEqual({ id: '1', username: 'Ana', name: 'Ana', email: null, image: null, role: 'admin' })
  expect(toAuthUser({ ...user, banned: true }, roleOf)).toBeNull()
  expect(toAuthUser(null, roleOf)).toBeNull()
})

test('toAuthUser: createdAt as ISO 8601 when the session has it (Date or string), absent otherwise', () => {
  const { roleOf } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
  const user = { id: '1', name: 'Ana', email: 'ana@example.com', username: 'ana' }
  expect(toAuthUser({ ...user, createdAt: new Date('2026-12-04T06:00:00Z') }, roleOf)?.createdAt).toBe('2026-12-04T06:00:00.000Z')
  expect(toAuthUser({ ...user, createdAt: '2026-11-01T10:30:00.000Z' }, roleOf)?.createdAt).toBe('2026-11-01T10:30:00.000Z')
  expect(toAuthUser({ ...user, createdAt: 'not a date' }, roleOf)).not.toHaveProperty('createdAt')
  expect(toAuthUser({ ...user, createdAt: null }, roleOf)).not.toHaveProperty('createdAt')
  expect(toAuthUser(user, roleOf)).not.toHaveProperty('createdAt')
})

describe('standardAuthOptions: passkey origins', () => {
  const base = {
    appName: 'Example',
    siteUrl: 'https://app.example.com',
    settings: authSettings({ E2E: '1' }),
    database: undefined,
    admin: { defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set<string>(),
    usernameFallback: 'member',
  }
  const passkeyOptions = (options: ReturnType<typeof standardAuthOptions>) => {
    const plugin = options.plugins.find((p) => p.id === 'passkey')
    return plugin && 'options' in plugin ? (plugin.options as { origin?: unknown }) : null
  }

  test("'listed' (the default): the site, local origins and the Android app", () => {
    const options = standardAuthOptions({ ...base, localOrigins: ['http://localhost:5173'], androidCertSha256: ['00:01'] })
    expect(passkeyOptions(options)?.origin).toEqual(['https://app.example.com', 'http://localhost:5173', 'android:apk-key-hash:AAE'])
  })

  test("'request': no list, so Better Auth uses the request's own (allowed) origin", () => {
    const options = standardAuthOptions({ ...base, passkeyOrigin: 'request' })
    expect(passkeyOptions(options)).not.toBeNull()
    expect(passkeyOptions(options)?.origin).toBeUndefined()
  })

  test("'request' refuses the Android app's certificates and local origins", () => {
    expect(() => standardAuthOptions({ ...base, passkeyOrigin: 'request', androidCertSha256: ['00:01'] })).toThrow('passkeyOrigin')
    expect(() => standardAuthOptions({ ...base, passkeyOrigin: 'request', localOrigins: ['http://localhost:5173'] })).toThrow(
      'passkeyOrigin',
    )
  })
})
