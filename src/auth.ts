/**
 * Better Auth, set up the same way in every app: pieces for the server, and `standardAuthOptions`, a
 * preset that puts them together. The app keeps what is its own: its name and address, database and
 * schema, roles and permissions, texts, and what happens to its data when an account is deleted.
 *
 * Sign-in is a username or email with a password, passkeys (also the way back into an account whose
 * password is forgotten: no email is ever sent), and "Continue with Google" when its keys are set.
 * The website signs in with a cookie, the mobile app with `Authorization: Bearer` (the bearer plugin):
 * both reach the same session.
 *
 *   import { authSettings, standardAuthOptions } from '@jgb-solutions/kit/auth'
 *   const auth = betterAuth(standardAuthOptions({ appName, siteUrl, settings: authSettings(env), … }))
 *
 * Needs `better-auth` and `@better-auth/passkey` (optional peer dependencies of the kit).
 */
import { passkey } from '@better-auth/passkey'
import type { AuthContext, BetterAuthOptions, BetterAuthPlugin, BetterAuthRateLimitStorage } from 'better-auth'
import { getCurrentAdapter } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware } from 'better-auth/api'
import { admin, type AdminOptions } from 'better-auth/plugins/admin'
import { bearer } from 'better-auth/plugins/bearer'
import { username } from 'better-auth/plugins/username'
import { Clock, Data, Effect } from 'effect'
import {
  type AuthUser,
  isPlaceholderEmail,
  isReservedUsername,
  numberedUsernames,
  PASSWORD,
  USERNAME,
  usernameFromName,
} from './auth/rules'
import { addressInUse, noEmailAtSignUp } from './auth/address-in-use'
import { countIn } from './auth/count-in'
import { why } from './auth/why'
import { heldByOthers } from './auth/held-names'
import { ADDRESS_QUESTION_PATHS, onlyOpenPaths } from './auth/open-paths'
import { recentPasskey, sameIdentifier } from './auth/recent-passkey'
import { runFor, settle } from './auth/run'
import { givenUsername, sameNameAtOnce } from './auth/same-name'
import { signUpFields, signUpTries } from './auth/sign-up'
import { googleInTime } from './auth/google-wait'
import { noSessionOrigin } from './auth/session-origin'
import { LOCAL_HOSTS, siteOriginsOnly } from './auth/site-origins'
import { type UsernameChangeOptions, usernameChanges, usernamesFixed } from './auth/usernames'

export { oneLookup } from './auth/one-lookup'

type Env = Record<string, string | undefined>

/** Why a hook or an endpoint here refuses a request. */
class Refused extends Data.TaggedError('Refused')<{
  readonly status: 'TOO_MANY_REQUESTS' | 'BAD_REQUEST' | 'INTERNAL_SERVER_ERROR'
  readonly code: string
  readonly message: string
}> {}
const run = runFor(({ status, code, message }: Refused) => APIError.from(status, { code, message }))

/** The secret E2E test servers use when BETTER_AUTH_SECRET isn't set. Never accepted outside E2E. */
const E2E_SECRET = 'e2e-only-secret-never-used-in-production-0000'

export type GoogleSettings = {
  /** The web client first, then the mobile apps' clients (their ID tokens name them as audience). */
  clientId: string[]
  clientSecret: string
}

export type AuthSettings = {
  secret: string
  /** Public sign-up: on unless SIGN_UP=off. Existing accounts always sign in. */
  signUp: boolean
  /** Rate limits: always on, except on the E2E test server (every test comes from 127.0.0.1). */
  rateLimit: boolean
  /** Addresses whose new accounts start as admin when created with a confirmed address (Google), lower-cased. */
  adminEmails: string[]
  /** "Continue with Google": on only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are both set. */
  google: GoogleSettings | null
}

/**
 * Sign-in settings from the environment, the same on every host: BETTER_AUTH_SECRET, SIGN_UP,
 * ADMIN_EMAILS, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_MOBILE_CLIENT_IDS (comma-separated:
 * the Android and iOS clients). E2E=1 marks the E2E test server: its stand-in secret and its rate
 * limits off are refused on a production server that listens beyond this machine (NODE_ENV=production
 * with HOST unset or not a loopback address), so a stray E2E=1 can't start production with a public
 * secret. E2E servers run a production build on 127.0.0.1. Throws without a secret.
 */
export function authSettings(env: Env): AuthSettings {
  const e2e = env.E2E === '1'
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes((env.HOST ?? '').trim().toLowerCase())
  if (e2e && env.NODE_ENV === 'production' && !loopback)
    throw new Error('E2E=1 is set on a production server that listens beyond this machine: remove it.')
  const secret = env.BETTER_AUTH_SECRET || (e2e ? E2E_SECRET : '')
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set.')
  const list = (value: string | undefined) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  const web = env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim()
  return {
    secret,
    signUp: env.SIGN_UP !== 'off',
    rateLimit: !e2e,
    adminEmails: list(env.ADMIN_EMAILS).map((email) => email.toLowerCase()),
    google: web && clientSecret ? { clientId: [web, ...list(env.GOOGLE_MOBILE_CLIENT_IDS)], clientSecret } : null,
  }
}

/**
 * The role a new account starts with: `adminRole` for an address in ADMIN_EMAILS, but only when the
 * address is confirmed (Google sets `emailVerified` from its `email_verified`; a sign-up with an email
 * address never does, since no email is sent). Otherwise anyone could sign up first with an admin's
 * address and take the role. Else `defaultRole`.
 */
export function roleForNewUser<R extends string>(
  user: { email: string; emailVerified?: unknown },
  adminEmails: readonly string[],
  defaultRole: R,
  adminRole: R,
): R {
  return user.emailVerified === true && adminEmails.includes(user.email.trim().toLowerCase()) ? adminRole : defaultRole
}

/**
 * Better Auth's `baseURL`: the request's own host, but only the site's or a local one; anything else
 * falls back to the site. A forged Host header can't choose the passkeys' relying party or the
 * address in a callback. Better Auth trusts these hosts as origins too: on a live site,
 * `standardAuthOptions` leaves these local ones out (auth/site-origins.ts), and not others that an app names in `localHosts`.
 */
export function trustedBaseUrl(siteUrl: string, localHosts: readonly string[] = LOCAL_HOSTS) {
  return { allowedHosts: [new URL(siteUrl).host, ...localHosts], protocol: 'auto' as const, fallback: siteUrl }
}

/** An Android signing certificate's SHA-256 (`AB:CD:…`) as WebAuthn reports it: `android:apk-key-hash:<base64url>`. */
export function androidOrigin(sha256: string): string {
  const bytes = sha256
    .split(':')
    .map((pair) => String.fromCharCode(Number.parseInt(pair, 16)))
    .join('')
  return `android:apk-key-hash:${btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

/**
 * The Digital Asset Links statement for `/.well-known/assetlinks.json`: the Android app opens the
 * site's links and uses its passkeys. The package name and certificates are the app's own.
 */
export function assetLinks(packageName: string, sha256Fingerprints: readonly string[]) {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: [...sha256Fingerprints] },
    },
  ]
}

/**
 * Where passkeys may be used: the site, the local origins development and E2E use (a localhost page
 * can never use the real site's passkeys), and the Android app's certificates.
 */
export function passkeyOrigins(siteUrl: string, options: { local?: readonly string[]; androidCertSha256?: readonly string[] } = {}) {
  return [new URL(siteUrl).origin, ...(options.local ?? []), ...(options.androidCertSha256 ?? []).map(androidOrigin)]
}

/** Per-path limits on top of Better Auth's default (60 requests a minute): sign-in and sign-up attempts. */
export const RATE_LIMIT_RULES = {
  '/sign-in/email': { window: 60, max: 10 },
  '/sign-in/username': { window: 60, max: 10 },
  '/sign-up/email': { window: 60 * 60, max: 5 },
  // Every press of the sign-up button, refused or not: enough to find a free username. Not an address (auth/sign-up.ts).
  '/sign-up/tries': { window: 60 * 60, max: 30 },
  '/sign-in/social': { window: 60, max: 10 },
  '/callback/*': { window: 60, max: 10 },
  '/passkey/*': { window: 60, max: 20 },
  '/change-password': { window: 60, max: 5 },
  '/set-password': { window: 60, max: 5 },
  '/delete-user': { window: 60, max: 5 },
  '/google/nonce': { window: 60, max: 10 },
  // "An account already uses this address. Is it yours?": as a sign-in (its password tries also count per account).
  '/google-address/connect': { window: 60, max: 10 },
  '/google-address/new': { window: 60, max: 5 },
  // The live username check: enough for typing (one check per pause), too few to list usernames.
  '/is-username-available': { window: 60, max: 30 },
  // Name and username changes (a username changes at most once a month anyway: usernameChanges).
  '/update-user': { window: 60, max: 5 },
} as const

/** A counter store: Redis, Dragonfly, Workers KV with a Durable Object, or anything with an atomic increment. */
export type CounterStore = {
  /** Adds 1 to `key` and returns the new count; a new key expires after `ttlSeconds`. */
  incr(key: string, ttlSeconds: number): Promise<number>
}

/**
 * Rate-limit counts in this process's memory: a fixed window per key, at most `maxKeys` keys (the
 * oldest dropped first). The floor when the shared store is down, and enough for a single server.
 */
export function memoryRateLimit(now: () => number = Date.now, maxKeys = 100_000): BetterAuthRateLimitStorage {
  const counts = new Map<string, { slot: number; count: number }>()
  return {
    async consume(key, rule) {
      const windowMs = rule.window * 1000
      const slot = Math.floor(now() / windowMs)
      const entry = counts.get(key)
      const count = entry && entry.slot === slot ? entry.count + 1 : 1
      counts.delete(key)
      counts.set(key, { slot, count })
      if (counts.size > maxKeys) {
        const oldest = counts.keys().next().value
        if (oldest !== undefined) counts.delete(oldest)
      }
      if (count <= rule.max) return { allowed: true, retryAfter: null }
      return { allowed: false, retryAfter: Math.max(1, Math.ceil(((slot + 1) * windowMs - now()) / 1000)) }
    },
  }
}

/**
 * Rate-limit counts in a counter store (one increment per attempt, on a key per fixed window), never
 * as a database row per attempt. When the store can't answer, or not within two seconds, this process
 * counts in memory instead (and logs it): the limit holds per server until the store is back, and
 * sign-in never goes down with the cache.
 */
export function counterRateLimit(store: () => CounterStore, now: () => number = Date.now): BetterAuthRateLimitStorage {
  const consume = countIn(store, now, memoryRateLimit(now))
  return { consume: (key, rule) => settle(consume(key, rule)) }
}

/**
 * Sign-in attempts with one login (a username or an address), from any address: enough for a person
 * who mistypes, too few to guess a password. Someone who knows a username can use it up and keep its
 * owner out of password sign-in for a while (the price of any per-account limit); a passkey or Google
 * still works meanwhile. An account with an email has two logins, so two counts.
 */
export const ACCOUNT_SIGN_IN_RULE = { window: 15 * 60, max: 30 } as const

const SIGN_IN_FIELDS: Record<string, 'email' | 'username'> = { '/sign-in/email': 'email', '/sign-in/username': 'username' }

async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Counts one password try on a login, wherever it is typed. False when there were too many. The key is a hash, never the login itself. */
async function countSignIn(login: string, storage: BetterAuthRateLimitStorage): Promise<boolean> {
  const key = `login:${await sha256Hex(login.trim().toLowerCase())}|/sign-in`
  return (await storage.consume(key, ACCOUNT_SIGN_IN_RULE)).allowed
}

/**
 * Counts every password sign-in per login, before the password is checked: through /api/auth and
 * through direct `auth.api` calls alike (a hook runs for both), so changing address doesn't reset it.
 * Over the limit: 429 TOO_MANY_REQUESTS.
 */
export function accountSignInLimit(storage: BetterAuthRateLimitStorage) {
  const count = Effect.fnUntraced(function* (path: string, body: unknown): Effect.fn.Return<void, Refused> {
    const login: unknown = typeof body === 'object' && body !== null ? Reflect.get(body, SIGN_IN_FIELDS[path] ?? '') : undefined
    if (typeof login !== 'string' || !login.trim()) return
    if (!(yield* Effect.promise(() => countSignIn(login, storage))))
      return yield* new Refused({
        status: 'TOO_MANY_REQUESTS',
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many sign-in attempts for this account',
      })
  })
  return {
    id: 'account-sign-in-limit',
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => Object.hasOwn(SIGN_IN_FIELDS, ctx.path ?? ''),
          handler: createAuthMiddleware((ctx) => run(count(ctx.path, ctx.body))),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

/** How long a Google sign-in nonce stays usable. */
export const GOOGLE_NONCE_MINUTES = 5

const NONCE_PATHS = new Set(['/sign-in/social', '/link-social'])

/**
 * Single-use nonces for Google ID tokens (the app's native Google sheet). Better Auth checks a nonce
 * only when the client sends one, so a stolen ID token could be replayed for its whole hour. With this
 * plugin the app first asks POST /google/nonce, puts that nonce in Google's request and sends it with
 * the token; the nonce is spent on first use (INVALID_NONCE for an unknown, spent or expired one) and
 * Better Auth then checks the token carries it.
 *
 * `'optional'` still lets a token without a nonce through, for app builds made before this; switch
 * to `'required'` once every installed build sends one. The website's Google redirect is untouched.
 */
export function googleIdTokenNonce(options: { mode: 'optional' | 'required' }) {
  const refuse = (code: string, message: string) => new Refused({ status: 'BAD_REQUEST', code, message })

  const make = Effect.fnUntraced(function* ({ adapter, internalAdapter, logger, runInBackgroundOrAwait }: AuthContext) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32))
    const nonce = btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '')
    const now = yield* Clock.currentTimeMillis
    const expiresAt = new Date(now + GOOGLE_NONCE_MINUTES * 60_000)
    const stored = yield* Effect.promise(() =>
      internalAdapter.createVerificationValue({ identifier: `google-nonce:${nonce}`, value: '1', expiresAt }),
    )
    if (!stored)
      return yield* new Refused({
        status: 'INTERNAL_SERVER_ERROR',
        code: 'NONCE_NOT_STORED',
        message: 'The nonce could not be stored',
      })
    // Better Auth removes an expired row only when the same identifier is read again, which never
    // happens for an unused nonce: sweep expired verification rows here so they can't pile up.
    const sweep = Effect.tryPromise({
      try: () => adapter.deleteMany({ model: 'verification', where: [{ field: 'expiresAt', operator: 'lt', value: new Date(now) }] }),
      catch: (error) => ({ error }),
    }).pipe(
      Effect.asVoid,
      Effect.catch(({ error }) => Effect.sync(() => logger.error('google nonce: expired rows not swept', why(error)))),
    )
    yield* Effect.promise(async () => runInBackgroundOrAwait(settle(sweep)))
    return nonce
  })

  const spend = Effect.fnUntraced(function* ({ internalAdapter }: AuthContext, body: unknown): Effect.fn.Return<void, Refused> {
    const idToken = typeof body === 'object' && body !== null && 'idToken' in body ? body.idToken : undefined
    if (typeof idToken !== 'object' || idToken === null) return
    const nonce = 'nonce' in idToken && typeof idToken.nonce === 'string' ? idToken.nonce : ''
    if (!nonce) {
      if (options.mode === 'required') return yield* refuse('NONCE_REQUIRED', 'A nonce is required')
      return
    }
    const spent = yield* Effect.promise(() => internalAdapter.consumeVerificationValue(`google-nonce:${nonce}`))
    if (!spent) return yield* refuse('INVALID_NONCE', 'Unknown, used or expired nonce')
  })

  return {
    id: 'google-id-token-nonce',
    endpoints: {
      googleNonce: createAuthEndpoint('/google/nonce', { method: 'POST' }, async (ctx) => {
        const nonce = await run(make(ctx.context))
        ctx.setHeader('cache-control', 'no-store')
        return ctx.json({ nonce })
      }),
    },
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => NONCE_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware((ctx) => run(spend(ctx.context, ctx.body))),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

/**
 * Account linking, "merge only confirmed" (owner, 2026-11-24):
 *
 * - **Signing in with Google** joins an existing account with the same address only when both
 *   addresses are confirmed: Google's (`email_verified`; Google isn't a trusted provider) and the
 *   account's own. The app never sends email, so an account's address is confirmed only when it was
 *   made with Google or by an admin. Otherwise Better Auth refuses (`ACCOUNT_NOT_LINKED` after
 *   `authErrorCode`): someone could have signed up first with another person's address and a password
 *   they know. The person signs in with their password and connects Google from their account page.
 * - **Connecting Google while signed in** (Better Auth's `linkSocial`) proves both sides, so the Google
 *   address may differ from the account's: accounts made with a username have a placeholder address
 *   that could never match.
 *
 * The account keeps its name and picture (afterAccountSaved adds Google's picture if it had none).
 */
export const CONFIRMED_ACCOUNT_LINKING = {
  enabled: true,
  trustedProviders: [] as string[],
  requireLocalEmailVerified: true,
  allowDifferentEmails: true,
  updateUserInfoOnLink: false,
}

/** Better Auth's Google provider from the settings. Closing sign-up closes it for Google too. */
export function googleProvider(google: GoogleSettings, options: { signUp: boolean }) {
  return {
    clientId: google.clientId,
    clientSecret: google.clientSecret,
    disableImplicitSignUp: !options.signUp,
    prompt: 'select_account' as const,
  }
}

/**
 * The first free username for a new account made without one (Google): the person's name, and a short
 * number only when it's taken. A name with nothing to use, or one that reads like a reserved word,
 * gives `fallback` and a number ("member47"), and a name under 3 letters always gets a number.
 * `taken` answers which of the candidates are used (one query per round). After three rounds, a random one.
 */
export const freeUsername = (
  name: string | null | undefined,
  taken: (candidates: string[]) => Promise<ReadonlySet<string>>,
  fallback: string,
  reserved: readonly string[] = [],
): Promise<string> => settle(findFree(name, (candidates) => Effect.promise(async () => taken(candidates)), fallback, reserved))

const findFree = Effect.fnUntraced(function* (
  name: string | null | undefined,
  taken: (candidates: string[]) => Effect.Effect<ReadonlySet<string>>,
  fallback: string,
  reserved: readonly string[] = [],
) {
  const own = usernameFromName(name)
  const usable = own !== '' && !isReservedUsername(own, reserved)
  const base = usable ? own : usernameFromName(fallback) || 'member'
  for (let round = 0; round < 3; round++) {
    const alone = usable && round === 0 && own.length >= USERNAME.min ? [own] : []
    const candidates = [...alone, ...numberedUsernames(base)]
    const used = yield* taken(candidates)
    const free = candidates.find((candidate) => !used.has(candidate))
    if (free) return free
  }
  return `${base.slice(0, USERNAME.max - 12)}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
})

/** The picture in a Google ID token (already verified by Better Auth), when it is an https address of at most 2,000 characters. */
export function pictureFromIdToken(idToken: string | null | undefined): string | null {
  const payload = idToken?.split('.')[1]
  if (!payload) return null
  try {
    const claims: unknown = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')))
    const picture = claims && typeof claims === 'object' && 'picture' in claims ? claims.picture : null
    return typeof picture === 'string' && picture.startsWith('https://') && picture.length <= 2000 ? picture : null
  } catch {
    return null
  }
}

/** The part of Better Auth's internal adapter `afterAccountSaved` and its hook use. */
export type AccountAdapter = {
  findAccounts(userId: string): Promise<{ providerId: string }[]>
  deleteUserSessions(userId: string): Promise<unknown>
  findSession(token: string): Promise<{ user: { id: string } } | null>
  findUserById(userId: string): Promise<{ image?: string | null | undefined } | null>
  updateUser(userId: string, data: { image: string }): Promise<unknown>
}

/**
 * After an account row is saved, when it is Google joining an account that already had another way in:
 *
 * - **Connected by the signed-in owner** (`signedInUserId` is the account's own, through Better
 *   Auth's `/link-social`): every session stays. The owner proved both sides, and signing their phone
 *   out because they connected Google on the web would be a bad surprise (Control Center, 2026-11-24).
 * - **Joined by a Google sign-in** (into a confirmed account, "merge only confirmed"): every session
 *   of the account ends, so one someone else held doesn't carry on. The Google sign-in gets its own
 *   session right after. Rare, and defensive.
 *
 * Either way, the account takes Google's picture if it had none. Returns whether it was such a join or
 * connection.
 */
export const afterAccountSaved = (account: SavedAccount, adapter: AccountAdapter, signedInUserId?: string | null): Promise<boolean> =>
  settle(accountSaved(account, adapter, signedInUserId))

type SavedAccount = { providerId: string; userId: string; idToken?: string | null | undefined }
const accountSaved = Effect.fnUntraced(function* (account: SavedAccount, adapter: AccountAdapter, signedInUserId?: string | null) {
  if (account.providerId !== 'google') return false
  const accounts = yield* Effect.promise(() => adapter.findAccounts(account.userId))
  if (!accounts.some((other) => other.providerId !== 'google')) return false
  if (signedInUserId !== account.userId) yield* Effect.promise(() => adapter.deleteUserSessions(account.userId))
  const picture = pictureFromIdToken(account.idToken)
  if (picture) {
    const user = yield* Effect.promise(() => adapter.findUserById(account.userId))
    if (user && !user.image) yield* Effect.promise(() => adapter.updateUser(account.userId, { image: picture }))
  }
  return true
})

/** The part of Better Auth's endpoint context the account hook reads. */
type AccountHookContext = {
  context: {
    internalAdapter: AccountAdapter
    session?: { user: { id: string } } | null
    authCookies: { sessionToken: { name: string } }
    secret: string
  }
  getSignedCookie(name: string, secret: string): Promise<string | null | false | undefined>
}

/**
 * Who is signed in behind the request, when anyone is: from the session on `/link-social` (cookie or
 * Bearer), or from the session cookie on the OAuth callback that completes a connection. A browser
 * holding another account's session is someone else, never the owner. Null on a plain sign-in.
 */
const signedInUserId = Effect.fnUntraced(function* (ctx: AccountHookContext) {
  const { session, authCookies, secret, internalAdapter } = ctx.context
  if (session) return session.user.id
  const orNobody = Effect.catch(() => Effect.succeed(null))
  const token = yield* Effect.tryPromise(() => ctx.getSignedCookie(authCookies.sessionToken.name, secret)).pipe(orNobody)
  if (typeof token !== 'string' || !token) return null
  const found = yield* Effect.tryPromise(() => internalAdapter.findSession(token)).pipe(orNobody)
  return found?.user.id ?? null
})

/**
 * A readable "signed in" cookie (no secret in it), set with every new session and cleared at sign-out
 * and account deletion. Cached public pages read it to decide whether to ask for the account. It may
 * outlive the session; the account call then answers no user and the page clears it.
 */
export function signedInFlagHook(name: string, maxAgeSeconds = 365 * 24 * 60 * 60) {
  return createAuthMiddleware(async (ctx) => {
    const options = { path: '/', sameSite: 'lax' as const, secure: ctx.context.authCookies.sessionToken.attributes.secure === true }
    if (ctx.context.newSession) ctx.setCookie(name, '1', { ...options, maxAge: maxAgeSeconds })
    else if (ctx.path === '/sign-out' || ctx.path === '/delete-user') ctx.setCookie(name, '', { ...options, maxAge: 0 })
  })
}

/**
 * The request as visitors made it. Behind a tunnel or proxy that ends HTTPS, a request for the site
 * arrives as `http://`; Better Auth builds its own address from the request, and Google refuses a
 * token exchange whose redirect address changed ("redirect_uri_mismatch"). Requests for the site get
 * its protocol back; other hosts stay as they are.
 */
export function asPublicRequest(request: Request, siteUrl: string): Request {
  const url = new URL(request.url)
  const site = new URL(siteUrl)
  if (url.host !== site.host || url.protocol === site.protocol) return request
  url.protocol = site.protocol
  return new Request(url, request)
}

/** How passwords are hashed: Bun's argon2id on Bun (`@jgb-solutions/kit/auth/bun`), Better Auth's scrypt elsewhere. */
export type PasswordHasher = {
  hash(password: string): Promise<string>
  verify(input: { hash: string; password: string }): Promise<boolean>
}

/** Better Auth's session user, with the fields the username and admin plugins add. */
export type SessionUser = {
  id: string
  name: string
  email: string
  emailVerified?: boolean | null | undefined
  image?: string | null | undefined
  username?: string | null | undefined
  displayUsername?: string | null | undefined
  role?: string | null | undefined
  banned?: boolean | null | undefined
  /** Better Auth's `createdAt`: a Date on the server, an ISO string once serialized. */
  createdAt?: Date | string | null | undefined
}

/** The account's creation time as ISO 8601, or null when it's missing or not a valid date. */
function createdIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** The signed-in person from a session's user, or null for none or a suspended account. */
export function toAuthUser<Role extends string>(
  user: SessionUser | null | undefined,
  roleOf: (stored: string | null | undefined) => Role,
): AuthUser<Role> | null {
  if (!user || user.banned) return null
  return {
    id: user.id,
    username: user.displayUsername || user.username || user.name,
    name: user.name,
    email: isPlaceholderEmail(user.email) ? null : user.email,
    ...(typeof user.emailVerified === 'boolean' && !isPlaceholderEmail(user.email) ? { emailConfirmed: user.emailVerified } : {}),
    image: user.image ?? null,
    role: roleOf(user.role),
    ...withCreatedAt(createdIso(user.createdAt)),
  }
}

const withCreatedAt = (createdAt: string | null): { createdAt?: string } => (createdAt ? { createdAt } : {})

type Adapter = AuthContext['adapter']

export type StandardAuthInput<A extends AdminOptions> = {
  /** The app's name, shown by passkey managers. */
  appName: string
  /** The site's public address, `https://…`. */
  siteUrl: string
  settings: AuthSettings
  /** Better Auth's database: `drizzleAdapter(db, { provider: 'sqlite', schema })`, or a `bun:sqlite` database. */
  database: BetterAuthOptions['database']
  /** The admin plugin's access control and roles: `{ ac, roles, defaultRole: 'user', adminRoles: ['admin'] }`. */
  admin: A & { defaultRole: string; adminRoles: string[] }
  /**
   * Which of these usernames are used: one query, for a new Google account's username. Ask with the app's own database, not with
   * Better Auth's adapter: a sign-up's transaction is open meanwhile.
   */
  takenUsernames: (candidates: string[]) => Promise<ReadonlySet<string>>
  /** The word before a number when a name gives nothing to use ("listener", "member"…). */
  usernameFallback: string
  /**
   * Which origins may use passkeys. `'listed'` (the default): the site, `localOrigins` and the Android
   * app (`androidCertSha256`). `'request'`: the request's own origin, which `trustedBaseUrl` limits to
   * the site and local hosts, so the site, previews and any local port work, each with its own
   * passkeys. `'request'` can't serve the Android app.
   */
  passkeyOrigin?: 'listed' | 'request'
  /** Local origins allowed to use passkeys (development and E2E) with `passkeyOrigin: 'listed'`: `['http://localhost:5173']`. */
  localOrigins?: readonly string[]
  /** The Android app's signing certificates (SHA-256, `AB:CD:…`), for passkeys in the app. */
  androidCertSha256?: readonly string[]
  /** Where rate-limit counts go: `counterRateLimit(store)`. Without it, Better Auth's database storage. */
  rateLimitStorage?: BetterAuthRateLimitStorage
  /** Bun's argon2id (`@jgb-solutions/kit/auth/bun`); without it, Better Auth's scrypt. */
  password?: PasswordHasher
  /**
   * Google ID-token nonces (the app's native sign-in): `'optional'` (the default) or `'required'` once
   * every installed app build sends one. See `googleIdTokenNonce`.
   */
  googleNonce?: 'optional' | 'required'
  /** The name of a readable "signed in" cookie, when cached public pages need one. */
  signedInFlag?: string
  /** Removes the account's own data before it is deleted. Without it, accounts can't delete themselves. */
  beforeDeleteUser?: (user: { id: string }) => Promise<void>
  /** Sessions last this many days (30), renewed once a day while in use. */
  sessionDays?: number
  /**
   * Keeps with each session the internet address and the browser it was made from, for an app that shows people where they are
   * signed in. Off by default: neither is saved. An app that turns it on says so in its privacy page.
   */
  keepSessionOrigin?: boolean
  /** IP headers for rate limits, in order: only ones your proxy sets (`cf-connecting-ip` by default). */
  ipAddressHeaders?: string[]
  /**
   * Username changes (Better Auth's /update-user with `username`, and the live check
   * /is-username-available): the left username held for its account, one change a month. Needs the
   * `usernameHold` table (run the migrations). Without it, usernames can't change after sign-up.
   */
  usernameChanges?: UsernameChangeOptions
  /** The app's own reserved usernames (its name, its brand), on top of RESERVED_USERNAMES. */
  reservedUsernames?: readonly string[]
  /**
   * When Google confirms an address already typed on an account that never confirmed it, ask "Is it yours?"
   * instead of refusing (kit/auth/server's `googleAddress`). Turn it on with the page that asks. `{ phone: true }`: the
   * phone app may ask it too (kit/auth/expo's `askAddress`), and the question's answers open under /api/auth. An app build
   * that doesn't ask still gets the refusal.
   */
  askAddressOwner?: boolean | { phone: boolean }
  /**
   * `'none'` in an app that sends no email: sign-up asks for no address, and one sent anyway is dropped.
   * `'optional'` (the default) keeps the field.
   */
  signUpEmail?: 'none' | 'optional'
  /**
   * More of Better Auth's addresses to answer under /api/auth, as `/get-session`. Without it, only the ones the kit's
   * sign-in uses (`OPEN_AUTH_PATHS`): an app's own plugin with an endpoint for browsers lists it here.
   */
  openPaths?: readonly string[]
  /** The app's own plugins, after the standard ones. */
  plugins?: BetterAuthPlugin[]
  /** Must stay last: `tanstackStartCookies()` on TanStack Start, so server functions can set cookies. */
  lastPlugin?: BetterAuthPlugin
}

/**
 * The standard Better Auth options, for `betterAuth(standardAuthOptions({...}))`: username and email
 * sign-in with a password (no email ever sent: nothing to verify, no reset link), passkeys, Google
 * when its keys are set (it joins only confirmed accounts; a username from the name), roles through the admin
 * plugin with the first admins from ADMIN_EMAILS (confirmed addresses only), the bearer plugin for the mobile app, rate limits,
 * 30-day sessions that keep no address and no browser, and a 5-minute cookie cache.
 */
export function standardAuthOptions<A extends AdminOptions>(input: StandardAuthInput<A>) {
  const { settings } = input
  const fromRequest = input.passkeyOrigin === 'request'
  if (fromRequest && (input.androidCertSha256?.length || input.localOrigins?.length))
    throw new Error("passkeyOrigin 'request' can't take androidCertSha256 or localOrigins: use 'listed'.")
  const days = input.sessionDays ?? 30
  const counts = input.rateLimitStorage ?? memoryRateLimit()
  const phoneAsks = typeof input.askAddressOwner === 'object' && input.askAddressOwner.phone
  const question =
    settings.google && input.askAddressOwner
      ? addressInUse({ signUp: settings.signUp, storage: counts, phone: phoneAsks, ...(settings.rateLimit ? { countSignIn } : {}) })
      : null
  /** Of these names, the ones used by an account, reserved, or held by someone who left them. */
  const taken = Effect.fnUntraced(function* (names: string[], adapter: Pick<Adapter, 'findMany'> | null) {
    const used = yield* Effect.promise(async () => input.takenUsernames(names))
    const held = input.usernameChanges && adapter ? yield* heldByOthers(adapter, names, null) : []
    return new Set([...used, ...held, ...names.filter((name) => isReservedUsername(name, input.reservedUsernames ?? []))])
  })
  return {
    appName: input.appName,
    baseURL: trustedBaseUrl(input.siteUrl),
    secret: settings.secret,
    database: input.database,
    emailAndPassword: {
      enabled: true,
      disableSignUp: !settings.signUp,
      requireEmailVerification: false,
      minPasswordLength: PASSWORD.min,
      maxPasswordLength: PASSWORD.max,
      ...(input.password ? { password: input.password } : {}),
    },
    ...(settings.google
      ? {
          socialProviders: {
            google: {
              ...googleProvider(settings.google, { signUp: settings.signUp }),
              ...(question ? { mapProfileToUser: question.rememberProfile } : {}),
            },
          },
        }
      : {}),
    account: { accountLinking: CONFIRMED_ACCOUNT_LINKING },
    session: { expiresIn: days * 24 * 60 * 60, updateAge: 24 * 60 * 60, cookieCache: { enabled: true, maxAge: 5 * 60 } },
    ...(input.beforeDeleteUser ? { user: { deleteUser: { enabled: true, beforeDelete: input.beforeDeleteUser } } } : {}),
    rateLimit: {
      enabled: settings.rateLimit,
      window: 60,
      max: 60,
      // With a store of the app's, a phone's sign-ups are counted by signUpTries.
      customRules: { ...RATE_LIMIT_RULES, ...(input.rateLimitStorage ? { '/sign-up/email': false as const } : {}) },
      ...(input.rateLimitStorage ? { customStorage: input.rateLimitStorage } : { storage: 'database' as const }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (
            user: { email: string; name: string } & Record<string, unknown>,
            ctx: { path?: string; context: { adapter: unknown } } | null,
          ) => {
            const data: Record<string, unknown> = {
              ...user,
              role: roleForNewUser(user, settings.adminEmails, input.admin.defaultRole, input.admin.adminRoles[0] ?? 'admin'),
            }
            if (typeof data.username !== 'string' || !data.username) {
              // In the sign-up's own transaction: a database with one connection answers nobody else until it is over
              const adapter = ctx ? await getCurrentAdapter(ctx.context.adapter as Adapter) : null
              const name = await settle(
                findFree(user.name, (names) => taken(names, adapter), input.usernameFallback, input.reservedUsernames),
              )
              Object.assign(data, givenUsername(name, ctx?.path))
            }
            // What a form sent, or anybody else through its address. Google's own answers don't come this way.
            if (ctx?.path === '/sign-up/email') Object.assign(data, signUpFields(user, data.username))
            return { data }
          },
        },
      },
      account: {
        create: {
          after: async (account: SavedAccount, ctx: AccountHookContext | null) => {
            if (!ctx) return
            const { internalAdapter } = ctx.context
            await settle(Effect.flatMap(signedInUserId(ctx), (me) => accountSaved(account, internalAdapter, me)))
          },
        },
      },
    },
    ...(input.signedInFlag ? { hooks: { after: signedInFlagHook(input.signedInFlag) } } : {}),
    advanced: { ipAddress: { ipAddressHeaders: input.ipAddressHeaders ?? ['cf-connecting-ip'] } },
    plugins: [
      onlyOpenPaths([...(question && phoneAsks ? ADDRESS_QUESTION_PATHS : []), ...(input.openPaths ?? [])]),
      signUpTries({
        rules: RATE_LIMIT_RULES,
        reserved: input.reservedUsernames ?? [],
        holds: Boolean(input.usernameChanges),
        asksEmail: input.signUpEmail !== 'none',
        open: settings.signUp,
        storage: settings.rateLimit ? (input.rateLimitStorage ?? null) : null,
      }),
      siteOriginsOnly(),
      username({
        minUsernameLength: USERNAME.min,
        maxUsernameLength: USERNAME.max,
        // ASCII letters, digits, dots and underscores, checked before lower-casing: no Unicode look-alikes.
        usernameValidator: (name) => /^[a-zA-Z0-9_.]+$/.test(name),
      }),
      passkey({
        rpName: input.appName,
        // Without an origin list, Better Auth checks passkeys against the request's own origin.
        ...(fromRequest
          ? {}
          : {
              origin: passkeyOrigins(input.siteUrl, {
                ...(input.localOrigins ? { local: input.localOrigins } : {}),
                ...(input.androidCertSha256 ? { androidCertSha256: input.androidCertSha256 } : {}),
              }),
            }),
        registration: { afterVerification: sameIdentifier },
      }),
      admin(input.admin),
      bearer(),
      // These read the app's Bearer token themselves: a before hook never sees what bearer() changes.
      input.usernameChanges
        ? usernameChanges({ ...input.usernameChanges, reserved: input.reservedUsernames ?? [] })
        : usernamesFixed({ reserved: input.reservedUsernames ?? [] }),
      // A passkey sign-in stands in for a forgotten password, and deleting an account always asks again.
      recentPasskey(),
      sameNameAtOnce(async (name) => (await input.takenUsernames([name])).has(name)),
      // Per-login sign-in counts, in the same store as the other limits (in memory with the database store).
      ...(settings.rateLimit ? [accountSignInLimit(counts)] : []),
      ...(settings.google ? [googleIdTokenNonce({ mode: input.googleNonce ?? 'optional' }), googleInTime()] : []),
      ...(input.keepSessionOrigin ? [] : [noSessionOrigin()]),
      ...(input.signUpEmail === 'none' ? [noEmailAtSignUp()] : []),
      // After the per-login count: that one is on the address as typed.
      ...(question ? [question.plugin] : []),
      ...(input.plugins ?? []),
      ...(input.lastPlugin ? [input.lastPlugin] : []),
    ],
  } satisfies BetterAuthOptions
}
