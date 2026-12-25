import { describe, expect, test } from 'bun:test'
import * as SimpleWebAuthn from '@simplewebauthn/browser'
import { afterSignIn, createPendingAction, passkeyClient, readSignedInFlag, type WebAuthnBrowser } from './browser'

// The real library fits the type the app passes in.
const real: WebAuthnBrowser = SimpleWebAuthn

type Answer = { status: number; body: unknown } | 'offline'

/** A fetch that answers by path, recording what was sent. */
function fakeFetch(answers: Record<string, Answer>) {
  const sent: { url: string; body: unknown }[] = []
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const answer = answers[url.split('?')[0] ?? url]
    if (!answer || answer === 'offline') throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(answer.body), { status: answer.status })
  }) as typeof globalThis.fetch
  return { fetch, sent }
}

const webauthn = (outcome: 'ok' | 'cancel'): WebAuthnBrowser => ({
  startAuthentication: async () => (outcome === 'ok' ? { id: 'assertion' } : Promise.reject(new Error('NotAllowedError'))),
  startRegistration: async () => (outcome === 'ok' ? { id: 'credential' } : Promise.reject(new Error('NotAllowedError'))),
})

const BASE = '/api/auth/passkey'

describe('passkeyClient', () => {
  test('signs in: options, the ceremony, then verification with the response', async () => {
    expect(typeof real.startAuthentication).toBe('function')
    const { fetch, sent } = fakeFetch({
      [`${BASE}/generate-authenticate-options`]: { status: 200, body: { challenge: 'abc' } },
      [`${BASE}/verify-authentication`]: { status: 200, body: { session: {} } },
    })
    const passkeys = passkeyClient({ webauthn: async () => webauthn('ok'), fetch })
    expect(await passkeys.signIn()).toEqual({ ok: true })
    expect(sent.at(-1)).toEqual({ url: `${BASE}/verify-authentication`, body: { response: { id: 'assertion' } } })
  })

  test('adds a named passkey', async () => {
    const { fetch, sent } = fakeFetch({
      [`${BASE}/generate-register-options`]: { status: 200, body: { challenge: 'abc' } },
      [`${BASE}/verify-registration`]: { status: 200, body: {} },
    })
    expect(await passkeyClient({ webauthn: async () => webauthn('ok'), fetch, base: `${BASE}/` }).add('My phone')).toEqual({ ok: true })
    expect(sent[0]?.url).toBe(`${BASE}/generate-register-options?name=My%20phone`)
    expect(sent[1]?.body).toEqual({ response: { id: 'credential' }, name: 'My phone' })
  })

  test('answers codes: cancelled, refused, offline, not options', async () => {
    const options = { [`${BASE}/generate-authenticate-options`]: { status: 200, body: { challenge: 'abc' } } }
    const cancelled = passkeyClient({ webauthn: async () => webauthn('cancel'), fetch: fakeFetch(options).fetch })
    expect(await cancelled.signIn()).toEqual({ ok: false, code: 'CANCELLED' })

    const refused = fakeFetch({ ...options, [`${BASE}/verify-authentication`]: { status: 401, body: { code: 'PASSKEY_NOT_FOUND' } } })
    expect(await passkeyClient({ webauthn: async () => webauthn('ok'), fetch: refused.fetch }).signIn()).toEqual({
      ok: false,
      code: 'PASSKEY_NOT_FOUND',
    })

    const tooMany = fakeFetch({ [`${BASE}/generate-authenticate-options`]: { status: 429, body: null } })
    expect(await passkeyClient({ webauthn: async () => webauthn('ok'), fetch: tooMany.fetch }).signIn()).toEqual({
      ok: false,
      code: 'FAILED',
    })

    expect(await passkeyClient({ webauthn: async () => webauthn('ok'), fetch: fakeFetch({}).fetch }).signIn()).toEqual({
      ok: false,
      code: 'NETWORK',
    })

    const odd = fakeFetch({ [`${BASE}/generate-authenticate-options`]: { status: 200, body: { nope: true } } })
    expect(await passkeyClient({ webauthn: async () => webauthn('ok'), fetch: odd.fetch }).signIn()).toEqual({
      ok: false,
      code: 'INVALID_OPTIONS',
    })
  })
})

test('a passkey whose code can’t be loaded is NETWORK, not CANCELLED', async () => {
  const fetch = (async () => Response.json({ challenge: 'c' })) as unknown as typeof globalThis.fetch
  const gone = passkeyClient({ webauthn: () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')), fetch })
  expect(await gone.signIn()).toEqual({ ok: false, code: 'NETWORK' })
  expect(await gone.add('Laptop')).toEqual({ ok: false, code: 'NETWORK' })
})

describe('createPendingAction', () => {
  test('runs what the visitor tapped once, then forgets it', async () => {
    const pending = createPendingAction<'favorite' | 'follow'>()
    let ran = 0
    pending.set({ kind: 'favorite', name: 'Blue Song', run: async () => ran++ })
    expect(pending.name()).toBe('Blue Song')
    expect(await pending.finish('signed-in')).toBe('favorite')
    expect(ran).toBe(1)
    expect(await pending.finish('signed-in')).toBe('signed-in')
    expect(await pending.finish()).toBeUndefined()
  })

  test('a failed action answers undefined; clear drops it', async () => {
    const pending = createPendingAction<'follow'>()
    pending.set({ kind: 'follow', run: async () => Promise.reject(new Error('offline')) })
    expect(await pending.finish('signed-in')).toBeUndefined()
    pending.set({ kind: 'follow', run: async () => {} })
    pending.clear()
    expect(pending.name()).toBeUndefined()
    expect(await pending.finish()).toBeUndefined()
  })
})

describe('afterSignIn and readSignedInFlag', () => {
  test('adds #done= when something was done', () => {
    expect(afterSignIn('/song/1#comments', 'favorite')).toBe('/song/1#done=favorite')
    expect(afterSignIn('/song/1', undefined)).toBe('/song/1')
  })

  test('reads the flag by exact name and value', () => {
    expect(readSignedInFlag('app_in', 'theme=dark; app_in=1')).toBe(true)
    expect(readSignedInFlag('app_in', 'app_in=')).toBe(false)
    expect(readSignedInFlag('app_in', 'my_app_in=1')).toBe(false)
    expect(readSignedInFlag('app_in', '')).toBe(false)
    expect(readSignedInFlag('app_in')).toBe(false)
  })
})
