/**
 * Cloudflare Access, checked on the server.
 *
 * Access signs people in at the edge and sends a signed token (a JWT, RS256) with every request it
 * lets through: the `Cf-Access-Jwt-Assertion` header, and the `CF_Authorization` cookie it sets for
 * the host. An edge rule only covers what it matches: client-side navigation and server functions
 * (`/_serverFn/…`, RPC calls) often don't pass through it. So the app checks the token itself, on every
 * protected call, with the team domain and the application's audience (AUD) tag it passes in.
 *
 * Fails closed: no settings, no token, a bad signature, the wrong issuer or audience, an expired
 * token, or keys that can't be fetched all mean no access.
 *
 *   import { verifyAccess } from '@jgb-solutions/kit/access'
 *   const result = await verifyAccess(request.headers, { teamDomain, aud })
 *   if (!result.ok) return new Response('Forbidden', { status: 403 })
 */
import { Effect } from 'effect'
import { createLocalJWKSet, type JSONWebKeySet, type JWTVerifyGetKey } from 'jose'
import { checkAccess } from './access/effect'
import type { AccessFailure, AccessResult, AccessSettings } from './access/token'

export { accessToken, type AccessFailure, type AccessResult, type AccessSettings } from './access/token'

const refused = (reason: AccessFailure): AccessResult => ({ ok: false, reason })

/** Checks the request's Access token against the team and application. Never throws. The check itself is in kit/access/effect. */
export function verifyAccess(headers: Headers, settings: AccessSettings | null | undefined): Promise<AccessResult> {
  return checkAccess(headers, settings).pipe(
    Effect.map((person): AccessResult => ({ ok: true, ...person })),
    Effect.catchTags({
      AccessNotConfigured: () => Effect.succeed(refused('not-configured')),
      AccessKeysUnavailable: () => Effect.succeed(refused('keys-unavailable')),
      AccessDenied: ({ reason }) => Effect.succeed(refused(reason)),
    }),
    Effect.runPromise,
  )
}

/** The environment variables that only an app's test server may set (see `accessTestKeys`). */
export const ACCESS_TEST_VARIABLES = ['ACCESS_TEST_JWKS', 'ACCESS_TEST_TEAM_DOMAIN', 'ACCESS_TEST_AUD'] as const

/**
 * Test keys: a test server signs its own tokens with a throwaway key pair and passes the public half
 * as a JSON Web Key Set in `ACCESS_TEST_JWKS`. Returns those keys only when the caller says this is a
 * test server (`enabled`); otherwise undefined, so the real keys are used. Anyone holding a test key
 * could sign in where these keys are accepted: enable them only in tests, and run
 * `accessTestProblems` where the production build starts.
 */
export function accessTestKeys(env: Record<string, string | undefined>, options: { enabled: boolean }): JWTVerifyGetKey | undefined {
  if (!options.enabled) return undefined
  const jwks = env.ACCESS_TEST_JWKS
  return jwks ? createLocalJWKSet(parseKeySet(jwks)) : undefined
}

/**
 * The production guard: what a production server must refuse to start with. Lists every test-only
 * variable that is set (`ACCESS_TEST_*`, plus any the app names in `alsoForbidden`, such as its E2E
 * flag); empty when the environment is safe. Outside production it always returns an empty list.
 *
 *   const problems = accessTestProblems(process.env, { production: process.env.APP_IMAGE === '1', alsoForbidden: ['E2E'] })
 *   if (problems.length) throw new Error(problems.join('\n'))
 */
export function accessTestProblems(
  env: Record<string, string | undefined>,
  options: { production: boolean; alsoForbidden?: readonly string[] },
): string[] {
  if (!options.production) return []
  const set = (name: string) => env[name] !== undefined && env[name] !== ''
  return [...ACCESS_TEST_VARIABLES, ...(options.alsoForbidden ?? [])]
    .filter(set)
    .map((name) => `${name} is set; it is for the test server only`)
}

function parseKeySet(text: string): JSONWebKeySet {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('ACCESS_TEST_JWKS must be a JSON Web Key Set (it is not JSON)')
  }
  if (typeof value !== 'object' || value === null || !('keys' in value) || !Array.isArray(value.keys)) {
    throw new Error('ACCESS_TEST_JWKS must be a JSON Web Key Set ({ "keys": [...] })')
  }
  return { keys: value.keys.filter((key): key is JSONWebKeySet['keys'][number] => typeof key === 'object' && key !== null) }
}
