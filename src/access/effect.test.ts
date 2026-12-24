import { afterEach, describe, expect, test } from 'bun:test'
import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose'
import { verifyAccess } from '../access'
import { AccessDenied, type AccessError, AccessKeysUnavailable, AccessNotConfigured, type AccessPerson, checkAccess } from './effect'

const TEAM = 'example-team.cloudflareaccess.com'
const AUD = 'test-audience-tag'
const pair = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' }
const settings = { teamDomain: TEAM, aud: AUD, keys: createLocalJWKSet({ keys: [jwk] }) }

const sign = (claims: JWTPayload = {}, kid = 'test-key') =>
  new SignJWT({ iss: `https://${TEAM}`, aud: AUD, sub: 'user-123', email: 'owner@example.com', iat: 0, exp: 600, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid })
    .sign(pair.privateKey)
const withToken = (token: string) => new Headers({ 'cf-access-jwt-assertion': token })

/** At a time the test chooses, in seconds. */
const at = (seconds: number, check: Effect.Effect<AccessPerson, AccessError>) =>
  Effect.runPromise(TestClock.setTime(seconds * 1000).pipe(Effect.andThen(Effect.result(check)), Effect.provide(TestClock.layer())))
const errorAt = async (seconds: number, check: Effect.Effect<AccessPerson, AccessError>): Promise<AccessError> => {
  const result = await at(seconds, check)
  if (result._tag !== 'Failure') throw new Error('it let someone in')
  return result.failure
}
const reasonAt = async (seconds: number, check: Effect.Effect<AccessPerson, AccessError>) => {
  const error = await errorAt(seconds, check)
  return error instanceof AccessDenied ? error.reason : error._tag
}

describe('checkAccess', () => {
  test('gives the person', async () => {
    const result = await at(60, checkAccess(withToken(await sign()), settings))
    expect(result).toMatchObject({ _tag: 'Success', success: { email: 'owner@example.com', subject: 'user-123' } })
  })

  test('goes by Effect’s clock, to the second', async () => {
    const check = checkAccess(withToken(await sign()), settings)
    expect((await at(629, check))._tag).toBe('Success')
    expect(await reasonAt(630, check)).toBe('expired')
    const early = checkAccess(withToken(await sign({ nbf: 100 })), settings)
    expect(await reasonAt(69, early)).toBe('invalid')
    expect((await at(70, early))._tag).toBe('Success')
  })

  test('the app’s own mistake has its own type', async () => {
    const headers = withToken(await sign())
    for (const wrong of [null, undefined, { ...settings, aud: ' ' }, { ...settings, teamDomain: 'evil.example.com' }])
      expect(await errorAt(60, checkAccess(headers, wrong))).toBeInstanceOf(AccessNotConfigured)
  })

  test('says why a token isn’t good, and holds nothing of it', async () => {
    const cases: [string | null, string][] = [
      [null, 'no-token'],
      [await sign({ iss: 'https://other.cloudflareaccess.com' }), 'wrong-issuer'],
      [await sign({ aud: 'another-app' }), 'wrong-audience'],
      [await sign({}, 'another-key'), 'bad-signature'],
      ['not-a-jwt', 'invalid'],
      [await sign({ exp: 1 }), 'expired'],
    ]
    for (const [token, reason] of cases) {
      const error = await errorAt(60, checkAccess(token ? withToken(token) : new Headers(), settings))
      expect(error).toBeInstanceOf(AccessDenied)
      expect(error.message).toBe(`access: ${reason}`)
      expect(Object.keys(error).sort()).toEqual(['_tag', 'reason'])
      expect(Bun.inspect(error)).not.toMatch(/owner@example\.com|user-123/)
      if (token) expect(Bun.inspect(error)).not.toContain(token)
    }
  })

  test('no change to a token gets in, wherever it is', async () => {
    const token = await sign()
    const signature = token.lastIndexOf('.') + 1
    for (let i = 0; i < token.length; i += 3) {
      // The last letter of the signature holds bits that count for nothing
      if (token[i] === '.' || i === token.length - 1) continue
      const changed = token.slice(0, i) + (token[i] === 'A' ? 'B' : 'A') + token.slice(i + 1)
      expect(await reasonAt(60, checkAccess(withToken(changed), settings)), `letter ${i}, signature from ${signature}`).toMatch(
        /^(bad-signature|invalid|wrong-|expired)/,
      )
    }
  })
})

describe('settings', () => {
  test('a token that expires while the keys are on their way is refused', async () => {
    const token = await sign()
    const program = Effect.gen(function* () {
      yield* TestClock.setTime(627_000)
      const context = yield* Effect.context<never>()
      const slow: typeof settings.keys = Object.assign(
        async (...asked: Parameters<typeof settings.keys>) => {
          await Effect.runPromiseWith(context)(TestClock.adjust('5 seconds'))
          return settings.keys(...asked)
        },
        { jwks: settings.keys.jwks },
      )
      return yield* Effect.flip(checkAccess(withToken(token), { ...settings, keys: slow }))
    })
    expect(await Effect.runPromise(program.pipe(Effect.provide(TestClock.layer())))).toMatchObject({ reason: 'expired' })
  })

  test('from JavaScript: null is as left out, and one that throws lets nobody in', async () => {
    const now = Math.floor(Date.now() / 1000)
    const headers = withToken(await sign({ iat: now, exp: now + 600 }))
    // What the types refuse, and JavaScript can still pass
    const loose: (headers: Headers, settings: never) => ReturnType<typeof verifyAccess> = verifyAccess
    const pass = (changed: object) => loose(headers, { ...settings, ...changed } as never)
    expect(await pass({ clockToleranceSeconds: null })).toMatchObject({ ok: true })
    expect(await pass({ keys: pair.publicKey })).toMatchObject({ ok: true })
    const broken = Object.defineProperty({ ...settings }, 'keys', {
      get() {
        throw new Error('no settings')
      },
    })
    expect(await verifyAccess(headers, broken)).toEqual({ ok: false, reason: 'invalid' })
    expect(await verifyAccess(new Headers(), broken)).toEqual({ ok: false, reason: 'no-token' })
  })
})

describe('the keys', () => {
  const real = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = real
  })
  /** Access answers for its keys with this. A team of its own for each test: the keys are kept per team. */
  let team = 0
  const answering = (answer: () => Response | Promise<Response>) => {
    const asked: string[] = []
    const fake = async (input: string | URL | Request) => {
      asked.push(String(input))
      return answer()
    }
    globalThis.fetch = Object.assign(fake, { preconnect: () => {} })
    return { asked, settings: { teamDomain: `team-${++team}.cloudflareaccess.com`, aud: AUD } }
  }
  const signFor = (teamDomain: string) => sign({ iss: `https://${teamDomain}` })

  test('come from the team’s address, once', async () => {
    const { asked, settings } = answering(() => Response.json({ keys: [jwk] }))
    const check = checkAccess(withToken(await signFor(settings.teamDomain)), settings)
    expect((await at(60, check))._tag).toBe('Success')
    expect((await at(60, check))._tag).toBe('Success')
    expect(asked).toEqual([`https://${settings.teamDomain}/cdn-cgi/access/certs`])
  })

  test.each([
    ['a network that fails', () => Promise.reject(new TypeError('fetch failed'))],
    ['a network that fails in its own way', () => Promise.reject(new Error('internal error'))],
    ['a 500', () => new Response('', { status: 500 })],
    ['a page', () => new Response('<html>')],
    ['something else', () => Response.json({ no: 'keys' })],
  ])('%s: nobody gets in, and it isn’t said of the token', async (_, answer) => {
    const { settings } = answering(answer)
    const headers = withToken(await signFor(settings.teamDomain))
    const error = await errorAt(60, checkAccess(headers, settings))
    expect(error).toBeInstanceOf(AccessKeysUnavailable)
    expect(await verifyAccess(headers, settings)).toEqual({ ok: false, reason: 'keys-unavailable' })
  })

  test('that fail with the token in their error: ours says only its name', async () => {
    const token = await sign()
    const keys = () => Promise.reject(new RangeError(`no key for ${token}`))
    const error = await errorAt(60, checkAccess(withToken(token), { ...settings, keys }))
    expect(error).toMatchObject({ _tag: 'AccessKeysUnavailable', why: 'RangeError' })
    expect(Bun.inspect(error)).not.toContain(token)
  })

  test('that came back are used, without starting the server again', async () => {
    let up = false
    const { settings } = answering(() => (up ? Response.json({ keys: [jwk] }) : new Response('', { status: 503 })))
    const check = checkAccess(withToken(await signFor(settings.teamDomain)), settings)
    expect(await errorAt(60, check)).toBeInstanceOf(AccessKeysUnavailable)
    up = true
    expect((await at(60, check))._tag).toBe('Success')
  })
})
