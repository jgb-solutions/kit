/**
 * kit/access/effect: the Cloudflare Access check for a server written with Effect. kit/access runs this same check and answers with a
 * promise. It fails closed: whatever goes wrong is an error, and only a token that passed every check gives a person.
 */
import { Clock, Data, Effect } from 'effect'
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { type AccessFailure, type AccessSettings, accessToken } from './token'

export type { AccessSettings } from './token'

/** No settings, no audience, or a team domain that isn't Access: the app's own mistake. */
export class AccessNotConfigured extends Data.TaggedError('AccessNotConfigured')<{ readonly message: string }> {}
/** Access's public keys can't be had right now, so no token can be checked: nobody gets in, and it may pass. */
export class AccessKeysUnavailable extends Data.TaggedError('AccessKeysUnavailable')<{
  readonly message: string
  /** The failure's code or name, never the failure itself: an app's own `keys` sees the token, and what it throws could quote it. */
  readonly why: string
}> {}
/** The request has no token, or one that isn't good. Says why, and never holds the token or what was in it. */
export class AccessDenied extends Data.TaggedError('AccessDenied')<{
  readonly message: string
  readonly reason: Exclude<AccessFailure, 'not-configured' | 'keys-unavailable'>
}> {}

export type AccessError = AccessNotConfigured | AccessKeysUnavailable | AccessDenied

export type AccessPerson = {
  /** The signed-in person's email, when the token carries one (service tokens don't). */
  email: string | null
  /** The token's subject: the Access user ID, or the service token's client ID. */
  subject: string | null
}

const TEAM_DOMAIN = /^[a-z0-9-]+\.cloudflareaccess\.com$/

/** Keys per team, made once: jose caches them and fetches again only for an unknown key ID. */
const remoteKeys = new Map<string, JWTVerifyGetKey>()

function keysFor(teamDomain: string): JWTVerifyGetKey {
  let keys = remoteKeys.get(teamDomain)
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`), { timeoutDuration: 5000 })
    remoteKeys.set(teamDomain, keys)
  }
  return keys
}

const denied = (reason: AccessDenied['reason']) => new AccessDenied({ message: `access: ${reason}`, reason })
const noKeys = (cause: unknown) => {
  const why = cause instanceof errors.JOSEError ? cause.code : cause instanceof Error ? cause.name : typeof cause
  return new AccessKeysUnavailable({ message: `access: the keys could not be read (${why})`, why })
}

/** Told apart where they happen: the keys that can't be had, and a token that no key matches. */
const orUnavailable =
  (keys: JWTVerifyGetKey): JWTVerifyGetKey =>
  async (header, token) => {
    try {
      return await keys(header, token)
    } catch (cause) {
      if (cause instanceof errors.JWKSNoMatchingKey || cause instanceof errors.JWKSMultipleMatchingKeys) throw cause
      throw noKeys(cause)
    }
  }

function errorOf(cause: unknown): AccessDenied | AccessKeysUnavailable {
  if (cause instanceof AccessKeysUnavailable) return cause
  if (cause instanceof errors.JWTExpired) return denied('expired')
  if (cause instanceof errors.JWTClaimValidationFailed) {
    if (cause.claim === 'iss') return denied('wrong-issuer')
    if (cause.claim === 'aud') return denied('wrong-audience')
    return denied('invalid')
  }
  if (cause instanceof errors.JWSSignatureVerificationFailed || cause instanceof errors.JWKSNoMatchingKey) return denied('bad-signature')
  // A key that came but can't be used
  if (cause instanceof TypeError) return noKeys(cause)
  return denied('invalid')
}

/**
 * Checks the request's Access token against the team and application, by Effect's clock. Nothing is tried again here. jose keeps the
 * keys it got; until it has some, each check asks Access for them.
 */
export const checkAccess = Effect.fnUntraced(function* (
  headers: Headers,
  settings: AccessSettings | null | undefined,
): Effect.fn.Return<AccessPerson, AccessError> {
  // Checked at run time too: JavaScript callers and settings read from the environment can pass anything.
  if (
    typeof settings?.aud !== 'string' ||
    !settings.aud.trim() ||
    typeof settings.teamDomain !== 'string' ||
    !TEAM_DOMAIN.test(settings.teamDomain)
  )
    return yield* new AccessNotConfigured({ message: 'access: no team domain or audience' })
  const { teamDomain, aud } = settings
  const token = accessToken(headers)
  if (!token) return yield* denied('no-token')
  const clock = yield* Clock.Clock
  const { payload } = yield* Effect.tryPromise({
    try: async () => {
      const keys = settings.keys ?? keysFor(teamDomain)
      // jose also takes a key itself, which JavaScript callers may pass
      return jwtVerify(token, typeof keys === 'function' ? orUnavailable(keys) : keys, {
        issuer: `https://${teamDomain}`,
        audience: aud,
        algorithms: ['RS256'],
        // Access tokens always carry these; a token without them isn't one.
        requiredClaims: ['exp', 'iat', 'iss', 'aud'],
        clockTolerance: settings.clockToleranceSeconds ?? 30,
        // Read when jose asks, after the keys came: a token can expire while they are on their way.
        get currentDate() {
          return new Date(clock.currentTimeMillisUnsafe())
        },
      })
    },
    catch: errorOf,
  })
  return {
    email: typeof payload.email === 'string' ? payload.email : null,
    subject: typeof payload.sub === 'string' ? payload.sub : null,
  }
})
