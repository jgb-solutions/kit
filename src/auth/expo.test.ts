import { describe, expect, mock, test } from 'bun:test'
import { createMobileAuth, googleIdToken, type SecureStorage } from './expo'

const ORIGIN = 'https://app.example.com'
type User = { id: string }

function memoryStorage(initial: Record<string, string> = {}): SecureStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItemAsync: async (key) => data.get(key) ?? null,
    setItemAsync: async (key, value) => void data.set(key, value),
    deleteItemAsync: async (key) => void data.delete(key),
  }
}

type Route = (body: unknown, headers: Headers) => Response
function fakeFetch(routes: Record<string, Route>) {
  const calls: { path: string; body: unknown; headers: Headers }[] = []
  const fn = mock(async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input).replace(`${ORIGIN}/api/auth`, '')
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    const headers = new Headers(init?.headers)
    calls.push({ path, body, headers })
    const route = routes[path]
    return route ? route(body, headers) : new Response('{}', { status: 404 })
  })
  return { fetch: fn as unknown as typeof fetch, calls }
}

const withToken = (token: string) => new Response('{}', { status: 200, headers: { 'set-auth-token': token } })

describe('createMobileAuth', () => {
  test('restore: no token → out; a live token → in; a dead one is dropped', async () => {
    const out = createMobileAuth<User>({ origin: ORIGIN, storage: memoryStorage(), tokenKey: 'k', fetchMe: async () => ({ id: 'x' }) })
    await out.restore()
    expect(out.getSession()).toEqual({ status: 'out' })

    const live = createMobileAuth<User>({
      origin: ORIGIN,
      storage: memoryStorage({ k: 't1' }),
      tokenKey: 'k',
      fetchMe: async () => ({ id: 'u1' }),
    })
    await live.restore()
    expect(live.getSession()).toEqual({ status: 'in', user: { id: 'u1' } })
    expect(live.authHeaders()).toEqual({ authorization: 'Bearer t1' })

    const storage = memoryStorage({ k: 'dead' })
    const dead = createMobileAuth<User>({
      origin: ORIGIN,
      storage,
      tokenKey: 'k',
      fetchMe: () => Promise.reject(Object.assign(new Error('no'), { code: 'UNAUTHORIZED' })),
    })
    await dead.restore()
    expect(dead.getSession()).toEqual({ status: 'out' })
    expect(storage.data.has('k')).toBe(false)
  })

  test('restore offline: unverified, never signed in; a later 401 anywhere forgets the token', async () => {
    const storage = memoryStorage({ k: 't1' })
    let online = false
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage,
      tokenKey: 'k',
      fetchMe: async () => {
        if (!online) throw new TypeError('Network request failed')
        return { id: 'u1' }
      },
    })
    await auth.restore()
    expect(auth.getSession()).toEqual({ status: 'unverified' })
    expect(storage.data.get('k')).toBe('t1')
    online = true
    await auth.restore()
    expect(auth.getSession()).toEqual({ status: 'in', user: { id: 'u1' } })

    expect(await auth.handleUnauthorized(new Error('boom'))).toBe(false)
    expect(auth.getSession().status).toBe('in')
    expect(await auth.handleUnauthorized({ code: 'UNAUTHORIZED' })).toBe(true)
    expect(auth.getSession()).toEqual({ status: 'out' })
    expect(auth.authHeaders()).toEqual({})
    expect(storage.data.has('k')).toBe(false)
  })

  test('signIn by username or email, keeps the token, tells subscribers', async () => {
    const { fetch, calls } = fakeFetch({ '/sign-in/username': () => withToken('t2'), '/sign-in/email': () => withToken('t3') })
    const storage = memoryStorage()
    const auth = createMobileAuth<User>({ origin: ORIGIN, storage, tokenKey: 'k', fetchMe: async () => ({ id: 'u1' }), fetch })
    const seen = mock(() => {})
    auth.subscribe(seen)
    expect(await auth.signIn(' Ana ', 'pw')).toEqual({ ok: true })
    expect(calls[0]).toMatchObject({ path: '/sign-in/username', body: { username: 'ana', password: 'pw' } })
    expect(calls[0]?.headers.get('origin')).toBe(ORIGIN)
    expect(storage.data.get('k')).toBe('t2')
    expect(seen).toHaveBeenCalled()
    expect(await auth.signIn('ana@example.com', 'pw')).toEqual({ ok: true })
    expect(calls[1]?.path).toBe('/sign-in/email')
  })

  test('failures come back as codes', async () => {
    const { fetch } = fakeFetch({
      '/sign-in/username': () => new Response(JSON.stringify({ code: 'INVALID_USERNAME_OR_PASSWORD' }), { status: 401 }),
      '/sign-in/email': () => new Response('{}', { status: 429 }),
    })
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage: memoryStorage(),
      tokenKey: 'k',
      fetchMe: async () => ({ id: 'u1' }),
      fetch,
    })
    expect(await auth.signIn('ana', 'pw')).toEqual({ ok: false, code: 'INVALID_USERNAME_OR_PASSWORD' })
    expect(await auth.signIn('ana@example.com', 'pw')).toEqual({ ok: false, code: 'TOO_MANY_REQUESTS' })
    expect(await auth.signIn('x@users.invalid', 'pw')).toEqual({ ok: false, code: 'INVALID_EMAIL_OR_PASSWORD' })
    expect(await auth.signIn('', 'pw')).toEqual({ ok: false, code: 'MISSING_FIELDS' })
    const offline = createMobileAuth<User>({
      origin: ORIGIN,
      storage: memoryStorage(),
      tokenKey: 'k',
      fetchMe: async () => ({ id: 'u1' }),
      fetch: (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch,
    })
    expect(await offline.signIn('ana', 'pw')).toEqual({ ok: false, code: 'NETWORK' })
  })

  test('signUp without an email uses a placeholder; Google sends the ID token', async () => {
    const { fetch, calls } = fakeFetch({ '/sign-up/email': () => withToken('t4'), '/sign-in/social': () => withToken('t5') })
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage: memoryStorage(),
      tokenKey: 'k',
      fetchMe: async () => ({ id: 'u1' }),
      fetch,
    })
    expect(await auth.signUp({ username: 'Ana', password: 'pw' })).toEqual({ ok: true })
    expect(calls[0]?.body).toMatchObject({ name: 'ana', username: 'ana', email: expect.stringMatching(/@users\.invalid$/) })
    expect(await auth.signInWithGoogle('id-token', { nonce: 'n' })).toEqual({ ok: true })
    expect(calls[1]?.body).toEqual({ provider: 'google', disableRedirect: true, idToken: { token: 'id-token', nonce: 'n' } })
  })

  test('signUp works without a global crypto (React Native): randomId, or NO_RANDOM_ID', async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true })
    try {
      const { fetch, calls } = fakeFetch({ '/sign-up/email': () => withToken('t6') })
      const options = { origin: ORIGIN, storage: memoryStorage(), tokenKey: 'k', fetchMe: async () => ({ id: 'u1' }), fetch }
      // Hermes without a randomId: a code, not a crash, and nothing sent.
      expect(await createMobileAuth<User>(options).signUp({ username: 'ana', password: 'pw' })).toEqual({ ok: false, code: 'NO_RANDOM_ID' })
      expect(calls).toHaveLength(0)
      // An email needs no random id.
      expect(await createMobileAuth<User>(options).signUp({ username: 'ana', password: 'pw', email: 'ana@example.com' })).toEqual({
        ok: true,
      })
      // With the app's randomId (expo-crypto's randomUUID): the placeholder is made from it.
      const withId = createMobileAuth<User>({ ...options, randomId: () => '1234-abcd' })
      expect(await withId.signUp({ username: 'ana', password: 'pw' })).toEqual({ ok: true })
      expect(calls[1]?.body).toMatchObject({ email: '1234abcd@users.invalid' })
    } finally {
      Object.defineProperty(globalThis, 'crypto', saved)
    }
  })

  test('Google: a refused join is ACCOUNT_NOT_LINKED; linkGoogle connects with the Bearer session', async () => {
    const { fetch, calls } = fakeFetch({
      '/sign-in/social': () => new Response(JSON.stringify({ code: 'OAUTH_LINK_ERROR', message: 'account not linked' }), { status: 401 }),
      '/link-social': () => new Response(JSON.stringify({ status: true, redirect: false, url: '' })),
    })
    const storage = memoryStorage({ k: 't8' })
    const auth = createMobileAuth<User>({ origin: ORIGIN, storage, tokenKey: 'k', fetchMe: async () => ({ id: 'u1' }), fetch })
    expect(await auth.signInWithGoogle('id-token')).toEqual({ ok: false, code: 'ACCOUNT_NOT_LINKED' })
    expect(await auth.linkGoogle('id-token')).toEqual({ ok: false, code: 'NO_SESSION' })
    await auth.restore()
    expect(await auth.linkGoogle('id-token')).toEqual({ ok: true })
    const link = calls.find((call) => call.path === '/link-social')
    expect(link?.headers.get('authorization')).toBe('Bearer t8')
    expect(link?.body).toEqual({ provider: 'google', disableRedirect: true, idToken: { token: 'id-token' } })
  })

  test('passkeys: sign in with the assertion; a cancelled prompt is CANCELLED', async () => {
    const { fetch, calls } = fakeFetch({
      '/passkey/generate-authenticate-options': () => new Response(JSON.stringify({ challenge: 'c' })),
      '/passkey/verify-authentication': () => withToken('t6'),
    })
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage: memoryStorage(),
      tokenKey: 'k',
      fetchMe: async () => ({ id: 'u1' }),
      fetch,
    })
    const get = mock(async () => ({ id: 'cred' }))
    expect(await auth.signInWithPasskey({ get, create: async () => null })).toEqual({ ok: true })
    expect(get).toHaveBeenCalledWith({ challenge: 'c' })
    expect(calls[1]?.body).toEqual({ response: { id: 'cred' } })
    expect(await auth.signInWithPasskey({ get: async () => null, create: async () => null })).toEqual({ ok: false, code: 'CANCELLED' })
  })

  test('signOut ends the server session and forgets the token', async () => {
    const { fetch, calls } = fakeFetch({ '/sign-out': () => new Response('{}') })
    const storage = memoryStorage({ k: 't7' })
    const auth = createMobileAuth<User>({ origin: ORIGIN, storage, tokenKey: 'k', fetchMe: async () => ({ id: 'u1' }), fetch })
    await auth.restore()
    await auth.signOut()
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer t7')
    expect(storage.data.has('k')).toBe(false)
    expect(auth.getSession()).toEqual({ status: 'out' })
  })
})

describe('what the phone says is what happened', () => {
  const unauthorized = () => Object.assign(new Error('no'), { code: 'UNAUTHORIZED' })
  const offline = () => new TypeError('Network request failed')
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  /** A `fetchMe` whose answers the test gives, in the order it wants. */
  function heldFetchMe() {
    const asked: { answer: (user: User) => void; refuse: (error: unknown) => void }[] = []
    return { asked, fetchMe: () => new Promise<User>((answer, refuse) => void asked.push({ answer, refuse })) }
  }

  test('a connection lost right after sign-up keeps the new account’s token, and restore() signs in', async () => {
    const { fetch } = fakeFetch({ '/sign-up/email': () => withToken('new') })
    const storage = memoryStorage()
    let online = false
    const signedIn: boolean[] = []
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage,
      tokenKey: 'k',
      fetch,
      fetchMe: () => (online ? Promise.resolve({ id: 'u1' }) : Promise.reject(offline())),
      onSignedIn: async (firstTime) => void signedIn.push(firstTime),
    })
    expect(await auth.signUp({ username: 'maria', password: 'pw' })).toEqual({ ok: true })
    expect([auth.getSession().status, storage.data.get('k'), signedIn]).toEqual(['unverified', 'new', []])
    online = true
    await auth.restore()
    expect(auth.getSession()).toEqual({ status: 'in', user: { id: 'u1' } })
    // What the phone holds is still synced as after a first sign-in, once.
    await auth.restore()
    expect(signedIn).toEqual([true, false])
  })

  test('too many tries: how long to wait, when the server says so', async () => {
    const make = (headers: Record<string, string>) => {
      const { fetch } = fakeFetch({ '/sign-up/email': () => new Response('{}', { status: 429, headers }) })
      return createMobileAuth<User>({ origin: ORIGIN, storage: memoryStorage(), tokenKey: 'k', fetch, fetchMe: async () => ({ id: 'u' }) })
    }
    const signUp = { username: 'maria', password: 'pw' }
    expect(await make({ 'x-retry-after': '2378' }).signUp(signUp)).toEqual({ ok: false, code: 'TOO_MANY_REQUESTS', retryAfter: 2378 })
    expect(await make({ 'x-retry-after': 'soon' }).signUp(signUp)).toEqual({ ok: false, code: 'TOO_MANY_REQUESTS' })
  })

  test('a token the server itself refuses is still dropped', async () => {
    const { fetch } = fakeFetch({ '/sign-in/username': () => withToken('dead') })
    const storage = memoryStorage()
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage,
      tokenKey: 'k',
      fetch,
      fetchMe: () => Promise.reject(unauthorized()),
    })
    expect(await auth.signIn('maria', 'pw')).toEqual({ ok: false, code: 'NO_SESSION' })
    expect([auth.getSession().status, storage.data.size]).toEqual(['out', 0])
  })

  /** With the app's error interceptor or without; the interceptor may say which token the call was sent with. */
  for (const interceptor of ['none', 'as before', 'with the headers sent'] as const)
    test(`a late "unauthorized" about the old token leaves the new session alone (interceptor: ${interceptor})`, async () => {
      const { fetch } = fakeFetch({ '/sign-in/username': () => withToken('new') })
      const storage = memoryStorage({ k: 'dead' })
      const held = heldFetchMe()
      const auth = createMobileAuth<User>({
        origin: ORIGIN,
        storage,
        tokenKey: 'k',
        fetch,
        fetchMe: async () => {
          const sent = auth.authHeaders()
          try {
            return await held.fetchMe()
          } catch (error) {
            if (interceptor === 'as before') await auth.handleUnauthorized(error)
            if (interceptor === 'with the headers sent') await auth.handleUnauthorized(error, sent)
            throw error
          }
        },
      })
      const launch = auth.restore()
      await tick()
      const signIn = auth.signIn('maria', 'pw')
      await tick()
      held.asked[1]?.answer({ id: 'u1' })
      expect(await signIn).toEqual({ ok: true })
      held.asked[0]?.refuse(unauthorized())
      await launch
      expect(auth.getSession()).toEqual({ status: 'in', user: { id: 'u1' } })
      expect(storage.data.get('k')).toBe('new')
    })

  test('handleUnauthorized with the headers sent: another token’s answer is ignored, this one’s forgets it', async () => {
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage: memoryStorage({ k: 't1' }),
      tokenKey: 'k',
      fetchMe: async () => ({ id: 'u1' }),
    })
    await auth.restore()
    expect(await auth.handleUnauthorized(unauthorized(), { authorization: 'Bearer t0' })).toBe(false)
    expect(await auth.handleUnauthorized(unauthorized(), {})).toBe(false)
    expect(auth.getSession().status).toBe('in')
    expect(await auth.handleUnauthorized(unauthorized(), auth.authHeaders())).toBe(true)
    expect(auth.getSession().status).toBe('out')
  })

  test('signed out while the check is on its way: they stay out', async () => {
    const { fetch } = fakeFetch({ '/sign-out': () => new Response('{}') })
    const held = heldFetchMe()
    const auth = createMobileAuth<User>({
      origin: ORIGIN,
      storage: memoryStorage({ k: 't1' }),
      tokenKey: 'k',
      fetch,
      fetchMe: held.fetchMe,
    })
    const launch = auth.restore()
    await tick()
    await auth.signOut()
    held.asked[0]?.answer({ id: 'u1' })
    await launch
    expect([auth.getSession(), auth.authHeaders()]).toEqual([{ status: 'out' }, {}])
  })

  test('signed in while the storage is still being read, or while a sign-out waits for the server: the new session stays', async () => {
    const { fetch: answers } = fakeFetch({ '/sign-in/username': () => withToken('new'), '/sign-out': () => new Response('{}') })
    let endSignOut = () => {}
    const fetch = (async (input: string, init?: RequestInit) => {
      if (input.endsWith('/sign-out')) await new Promise<void>((resolve) => (endSignOut = resolve))
      return answers(input, init)
    }) as unknown as typeof globalThis.fetch
    const storage = memoryStorage({ k: 'old' })
    let read = (_: string | null) => {}
    storage.getItemAsync = () => new Promise((resolve) => (read = resolve))
    const auth = createMobileAuth<User>({ origin: ORIGIN, storage, tokenKey: 'k', fetch, fetchMe: async () => ({ id: 'u1' }) })
    const launch = auth.restore()
    expect(await auth.signIn('maria', 'pw')).toEqual({ ok: true })
    read('old')
    await launch
    expect(auth.authHeaders()).toEqual({ authorization: 'Bearer new' })
    const signOut = auth.signOut()
    await tick()
    expect(await auth.signIn('maria', 'pw')).toEqual({ ok: true })
    endSignOut()
    await signOut
    expect([auth.getSession().status, storage.data.get('k')]).toEqual(['in', 'new'])
  })

  test('secure storage that refuses: signed in, with a word that it won’t last, and no older token left', async () => {
    const { fetch } = fakeFetch({ '/sign-in/username': () => withToken('new') })
    const storage = memoryStorage({ k: 'someone else’s' })
    storage.setItemAsync = () => Promise.reject(new Error('Keystore: could not encrypt'))
    const auth = createMobileAuth<User>({ origin: ORIGIN, storage, tokenKey: 'k', fetch, fetchMe: async () => ({ id: 'u1' }) })
    expect(await auth.signIn('maria', 'pw')).toEqual({ ok: true, notSaved: true })
    expect(auth.getSession()).toEqual({ status: 'in', user: { id: 'u1' } })
    expect(storage.data.size).toBe(0)
    // Back online, the check doesn't take the empty storage for a sign-out.
    await auth.restore()
    expect(auth.getSession().status).toBe('in')
  })

  test('passkeys: only the sheet is CANCELLED; a call without a connection is NETWORK', async () => {
    const make = (failing: string) => {
      const routes = {
        '/passkey/generate-register-options': () => Response.json({ challenge: 'c' }),
        '/passkey/generate-authenticate-options': () => Response.json({ challenge: 'c' }),
        '/passkey/verify-registration': () => new Response('{}'),
      }
      const { fetch } = fakeFetch({
        ...routes,
        [failing]: () => {
          throw offline()
        },
      })
      return createMobileAuth<User>({ origin: ORIGIN, storage: memoryStorage(), tokenKey: 'k', fetch, fetchMe: async () => ({ id: 'u' }) })
    }
    const sheet = { get: async () => ({ id: 'p' }), create: async () => ({ id: 'p' }) }
    const closed = { get: () => Promise.reject(new Error('closed')), create: () => Promise.reject(new Error('closed')) }
    const network = { ok: false, code: 'NETWORK' }
    expect(await make('/passkey/verify-registration').addPasskey(sheet, 'Phone')).toEqual(network)
    expect(await make('/passkey/generate-register-options').addPasskey(sheet, 'Phone')).toEqual(network)
    expect(await make('/passkey/generate-authenticate-options').signInWithPasskey(sheet)).toEqual(network)
    expect(await make('/passkey/verify-authentication').signInWithPasskey(sheet)).toEqual(network)
    expect(await make('none').addPasskey(sheet, 'Phone')).toEqual({ ok: true })
    expect(await make('none').addPasskey(closed, 'Phone')).toEqual({ ok: false, code: 'CANCELLED' })
    expect(await make('none').signInWithPasskey(closed)).toEqual({ ok: false, code: 'CANCELLED' })
  })
})

test('googleNonce: the nonce, or a code saying why not', async () => {
  const make = (fetch: typeof globalThis.fetch) =>
    createMobileAuth<User>({ origin: ORIGIN, storage: memoryStorage(), tokenKey: 'k', fetchMe: async () => ({ id: 'u' }), fetch })
  expect(await make(fakeFetch({ '/google/nonce': () => Response.json({ nonce: 'n1' }) }).fetch).googleNonce()).toEqual({
    ok: true,
    nonce: 'n1',
  })
  expect(await make(fakeFetch({}).fetch).googleNonce()).toEqual({ ok: false, code: 'NONCE_UNAVAILABLE' })
  expect(await make(fakeFetch({ '/google/nonce': () => new Response('{}', { status: 429 }) }).fetch).googleNonce()).toEqual({
    ok: false,
    code: 'TOO_MANY_REQUESTS',
  })
  const offline = (() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof fetch
  expect(await make(offline).googleNonce()).toEqual({ ok: false, code: 'NETWORK' })
})

describe('googleIdToken', () => {
  test('passes the nonce to the native sheet, and nothing when there is none', async () => {
    const seen: unknown[][] = []
    const module = { signIn: async (...args: [string, string?]) => (seen.push(args), { idToken: 't' }) }
    await googleIdToken(module, 'web', 'n1')
    await googleIdToken(module, 'web', null)
    expect(seen).toEqual([['web', 'n1'], ['web']])
  })

  const failing = (code: string, message = 'native') => ({
    signIn: async () => Promise.reject(Object.assign(new Error(message), { code })),
  })

  test('the token, or why not, as codes', async () => {
    expect(await googleIdToken({ signIn: async (id) => ({ idToken: `token-for-${id}` }) }, 'web-client')).toEqual({
      ok: true,
      idToken: 'token-for-web-client',
    })
    expect(await googleIdToken(null, 'web-client')).toEqual({ ok: false, code: 'GOOGLE_UNAVAILABLE' })
    expect(await googleIdToken({ signIn: async () => ({ idToken: 'x' }) }, undefined)).toEqual({ ok: false, code: 'GOOGLE_UNAVAILABLE' })
    expect(await googleIdToken(failing('ERR_CANCELLED'), 'c')).toEqual({ ok: false, code: 'CANCELLED' })
    expect(await googleIdToken(failing('ERR_NO_ACCOUNT'), 'c')).toEqual({ ok: false, code: 'NO_GOOGLE_ACCOUNT' })
    expect(await googleIdToken(failing('ERR_FAILED', 'Developer console is not set up correctly'), 'c')).toEqual({
      ok: false,
      code: 'GOOGLE_FAILED',
      detail: 'ERR_FAILED: Developer console is not set up correctly',
    })
    expect(await googleIdToken({ signIn: async () => ({ idToken: '' }) }, 'c')).toEqual({
      ok: false,
      code: 'GOOGLE_FAILED',
      detail: 'NO_TOKEN',
    })
  })
})
