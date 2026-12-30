/**
 * googleIdTokenNonce with a real Better Auth: a nonce is issued, spent once, and required when asked.
 * The ID tokens here are fake, so a sign-in that gets past the nonce fails at Google's signature check.
 */
import { Database } from 'bun:sqlite'
import { describe, expect, spyOn, test } from 'bun:test'
import { inspect } from 'node:util'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import { DrizzleQueryError } from 'drizzle-orm'
import { authSettings, standardAuthOptions } from '../auth'

const SITE = 'http://localhost:3000'
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }

async function setup(googleNonce?: 'optional' | 'required') {
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1', GOOGLE_CLIENT_ID: 'web.apps.example.com', GOOGLE_CLIENT_SECRET: 'secret' }),
    database: new Database(':memory:'),
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set<string>(),
    usernameFallback: 'member',
    ...(googleNonce ? { googleNonce } : {}),
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const post = async (path: string, body: unknown) => {
    const response = await auth.handler(
      new Request(`${SITE}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE },
        body: JSON.stringify(body),
      }),
    )
    return { status: response.status, body: (await response.json().catch(() => null)) as { code?: string; nonce?: string } | null }
  }
  const nonce = async () => (await post('/google/nonce', {})).body?.nonce ?? ''
  const signIn = (idToken: { token: string; nonce?: string }) => post('/sign-in/social', { provider: 'google', idToken })
  return { auth, nonce, signIn }
}

describe('googleIdTokenNonce', () => {
  test('a nonce is spent on first use; an unknown one is refused before the token is looked at', async () => {
    const { nonce, signIn } = await setup()
    const issued = await nonce()
    expect(issued).toMatch(/^[\w-]{43}$/)
    expect((await signIn({ token: 'fake', nonce: 'made-up' })).body?.code).toBe('INVALID_NONCE')
    const first = await signIn({ token: 'fake', nonce: issued })
    expect(first.status).not.toBe(200)
    expect(first.body?.code).not.toBe('INVALID_NONCE')
    expect((await signIn({ token: 'fake', nonce: issued })).body?.code).toBe('INVALID_NONCE')
  })

  test('issuing a nonce sweeps expired ones, and the answer is never cached', async () => {
    const { auth, nonce } = await setup()
    const context = await auth.$context
    await context.internalAdapter.createVerificationValue({
      identifier: 'google-nonce:old',
      value: '1',
      expiresAt: new Date(Date.now() - 1000),
    })
    const response = await auth.handler(new Request(`${SITE}/api/auth/google/nonce`, { method: 'POST', headers: { origin: SITE } }))
    expect(response.headers.get('cache-control')).toBe('no-store')
    await nonce()
    const left = await context.adapter.findMany({ model: 'verification', where: [{ field: 'identifier', value: 'google-nonce:old' }] })
    expect(left).toEqual([])
  })

  test('an expired nonce is refused', async () => {
    const { auth, signIn } = await setup()
    const context = await auth.$context
    await context.internalAdapter.createVerificationValue({
      identifier: 'google-nonce:stale',
      value: '1',
      expiresAt: new Date(Date.now() - 1000),
    })
    expect((await signIn({ token: 'fake', nonce: 'stale' })).body?.code).toBe('INVALID_NONCE')
  })

  test("'optional' lets a token without a nonce reach Google's check; 'required' refuses it", async () => {
    const optional = await setup()
    expect((await optional.signIn({ token: 'fake' })).body?.code).not.toBe('NONCE_REQUIRED')
    const required = await setup('required')
    expect((await required.signIn({ token: 'fake' })).body?.code).toBe('NONCE_REQUIRED')
  })

  test('direct auth.api calls go through the same check', async () => {
    const { auth } = await setup('required')
    const call = auth.api.signInSocial({ body: { provider: 'google', idToken: { token: 'fake' } }, headers: new Headers({ origin: SITE }) })
    await expect(call).rejects.toMatchObject({ body: { code: 'NONCE_REQUIRED' } })
  })
})

test('expired rows that can’t be swept: the log says why, without the query’s values', async () => {
  const { auth, nonce } = await setup()
  const { adapter } = await auth.$context
  adapter.deleteMany = () =>
    Promise.reject(new DrizzleQueryError('delete from "verification"', ['maria@example.com'], new Error('disk full')))
  const log = spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(await nonce()).toMatch(/^[\w-]{43}$/)
    const said = inspect(log.mock.calls, { depth: 9 })
    expect(said).toContain('expired rows not swept')
    expect(said).toContain('disk full')
    expect(said).not.toContain('maria@example.com')
  } finally {
    log.mockRestore()
  }
})
