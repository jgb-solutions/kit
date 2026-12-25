/**
 * The server side of accounts, the same in every app: sign-in, sign-up, password and passkeys,
 * Google, deleting one's own account and the admin's user management. Framework-free: give it the
 * Better Auth instance and a way to read the request's headers, and call its functions from server
 * functions or oRPC procedures. Answers are codes (`{ ok: false, code }`), never English: the app
 * words them in its own languages.
 *
 *   import { authServer } from '@jgb-solutions/kit/auth/server'
 *   const accounts = authServer({ auth: getAuth, headers: getRequestHeaders, roleOf, canOpenAdmin, rateLimit: { storage } })
 *   export const signIn = createServerFn({ method: 'POST' }).validator(…).handler(({ data }) => accounts.signIn(data))
 */
import type { BetterAuthRateLimitStorage } from 'better-auth'
import { getIP, isAPIError } from 'better-auth/api'
import { Clock, Data, Effect } from 'effect'
import { RATE_LIMIT_RULES, type SessionUser, toAuthUser } from '../auth'
import type { RecentPasskey } from './recent-passkey'
import {
  ADDRESS_CODES,
  type AuthUser,
  isPlaceholderEmail,
  PASSKEY_CODES,
  placeholderEmail,
  REAUTH_MINUTES,
  safeRedirect,
  usernameDraft,
} from './rules'
import { settle } from './run'

export { REAUTH_MINUTES }

/** What an action answers: done, or Better Auth's code (or one of this module's) for the app to word. */
export type AuthResult = { ok: true } | No
type No = { ok: false; code: string; retryAfter?: number }

/** Why not: the code to answer with, and how long to wait when it was tried too often. */
class Refused extends Data.TaggedError('Refused')<{ readonly code: string; readonly retryAfter?: number }> {}
const refuse = (code: string) => Effect.fail(new Refused({ code }))

/** Something of the app or of Better Auth. An app may give a plain value. What it throws comes out as it is. */
const ask = <A>(action: () => A | Promise<A>) => Effect.promise(async () => action())
/** The same, where Better Auth's own no is an answer: its APIError becomes a code, also the one of its check of what was sent. */
const attempt = <A>(action: () => A | Promise<A>): Effect.Effect<A, Refused> =>
  Effect.tryPromise({ try: async () => action(), catch: (error) => ({ error }) }).pipe(
    Effect.catch(({ error }) => (isAPIError(error) ? refuse(String(error.body?.code ?? error.status)) : Effect.die(error))),
  )

/** A new one for each answer: an app may add to it. */
const done = () => ({ ok: true }) as const
/** What this module's functions give: the answer, or the code. */
const answer = <A extends { ok: boolean }>(work: Effect.Effect<A, Refused>): Promise<A | No> =>
  settle(
    Effect.catchTag(work, 'Refused', ({ code, retryAfter }) =>
      Effect.succeed<No>({ ok: false, code, ...(retryAfter === undefined ? {} : { retryAfter }) }),
    ),
  )

/** Runs a Better Auth call: its APIError becomes `{ ok: false, code }`; any other error is thrown on. */
export const authResult = (action: () => Promise<unknown>): Promise<AuthResult> => answer(Effect.map(attempt(action), done))

/** Codes this module answers with besides Better Auth's own. */
export const AUTH_SERVER_CODES = {
  /** No signed-in person. */
  unauthorized: 'UNAUTHORIZED',
  /** Deleting an account with a password, without giving it or signing in with a passkey first. */
  passwordRequired: 'INVALID_PASSWORD',
  /**
   * Deleting an account without a password (made with Google) needs a sign-in from the last
   * `REAUTH_MINUTES`: sign in with Google again, then delete.
   */
  reauthRequired: 'REAUTH_REQUIRED',
  /** Sign-in with an account's placeholder address (it isn't a real one). */
  invalidLogin: 'INVALID_EMAIL_OR_PASSWORD',
  /** Better Auth answered a Google start without an address to go to. */
  noRedirect: 'NO_REDIRECT_URL',
  /** An admin acting on their own account (role, ban, password reset): they use their account page. */
  self: 'CANNOT_ACT_ON_SELF',
  /** Too many attempts from this address or on this account: try again after `retryAfter` seconds. */
  tooManyRequests: 'TOO_MANY_REQUESTS',
} as const

type Headers_ = Headers
type Call<Body> = { body: Body; headers: Headers_ }

/**
 * The part of Better Auth's `auth.api` this module calls (the standard preset's plugins: username,
 * passkey, admin, bearer). Declared here so any app's instance fits, whatever its roles and options.
 */
export type AuthApi<Role extends string = string> = {
  getSession(input: {
    headers: Headers_
    query?: { disableCookieCache?: boolean }
  }): Promise<{ user: SessionUser; session: { createdAt: Date | string } } | null>
  signInEmail(input: Call<{ email: string; password: string }>): Promise<unknown>
  signInUsername(input: Call<{ username: string; password: string }>): Promise<unknown>
  signUpEmail(input: Call<{ name: string; username: string; email: string; password: string }>): Promise<unknown>
  signOut(input: { headers: Headers_ }): Promise<unknown>
  changePassword(input: Call<{ currentPassword: string; newPassword: string; revokeOtherSessions: boolean }>): Promise<unknown>
  setPassword(input: Call<{ newPassword: string }>): Promise<unknown>
  listPasskeys(input: { headers: Headers_ }): Promise<readonly { id: string; name?: string | null | undefined; createdAt: Date | string }[]>
  deletePasskey(input: Call<{ id: string }>): Promise<unknown>
  listUserAccounts(input: { headers: Headers_ }): Promise<readonly { providerId: string }[]>
  signInSocial(input: Call<{ provider: 'google'; callbackURL: string; errorCallbackURL: string }>): Promise<{ url?: string | undefined }>
  linkSocialAccount(
    input: Call<{ provider: 'google'; callbackURL: string; errorCallbackURL: string }>,
  ): Promise<{ url?: string | undefined }>
  deleteUser(input: Call<{ password?: string }>): Promise<unknown>
  isUsernameAvailable(input: Call<{ username: string }>): Promise<{ available: boolean }>
  updateUser(input: Call<{ username?: string; displayUsername?: string; name?: string }>): Promise<unknown>
  /** standardAuthOptions' check of a sign-up form, before it counts as a sign-up. */
  signUpProblem?(input: Call<{ username: string; password: string; email?: string; name?: string }>): Promise<{ code: string | null }>
  /** standardAuthOptions' recent-passkey rules. */
  recentPasskeySignIn?(input: { headers: Headers_ }): Promise<RecentPasskey>
  newPasswordByPasskey?(input: Call<{ newPassword: string }>): Promise<unknown>
  /** Only with standardAuthOptions' `usernameChanges`. */
  usernameChangeStatus?(input: { headers: Headers_ }): Promise<{ nextChangeAt: string | null }>
  /** Only with standardAuthOptions' `askAddressOwner`. */
  googleAddress?(input: { headers: Headers_ }): Promise<{ email: string; canCreate: boolean } | null>
  googleAddressConnect?(input: Call<{ password?: string }>): Promise<{ redirect: string }>
  googleAddressNew?(input: { headers: Headers_ }): Promise<{ redirect: string }>
  addressNotice?(input: { headers: Headers_ }): Promise<{ removed: boolean }>
  addressNoticeSeen?(input: { headers: Headers_ }): Promise<unknown>
  listUsers(input: {
    headers: Headers_
    query: {
      limit: number
      offset: number
      sortBy: string
      sortDirection: 'asc' | 'desc'
      searchValue?: string
      searchField?: 'email' | 'name'
      searchOperator?: 'contains'
      filterField?: 'username'
      filterValue?: string
      filterOperator?: 'contains'
    }
  }): Promise<{ users: readonly (SessionUser & { createdAt: Date | string })[]; total: number }>
  setRole(input: Call<{ userId: string; role: Role }>): Promise<unknown>
  banUser(input: Call<{ userId: string; banReason?: string }>): Promise<unknown>
  unbanUser(input: Call<{ userId: string }>): Promise<unknown>
  setUserPassword(input: Call<{ userId: string; newPassword: string }>): Promise<unknown>
  revokeUserSessions(input: Call<{ userId: string }>): Promise<unknown>
}

/** Anything with Better Auth's `api` and `options` (the instance itself). */
export type AuthInstance<Role extends string = string> = { api: AuthApi<Role>; options: Parameters<typeof getIP>[1] }

/**
 * Rate limits for the account functions. Better Auth limits only requests to its own routes, never a
 * direct `auth.api` call, so these functions count each attempt themselves, in the same store and under
 * the same keys (`<ip>|<path>`, the client's address read the way the instance reads it), so attempts
 * through /api/auth and through these functions add up. Sign-in also counts per login (standardAuthOptions' accountSignInLimit hook), which holds
 * when the address changes. `'off'` only for E2E runs.
 */
export type AuthServerRateLimit = { storage: BetterAuthRateLimitStorage } | 'off'

export type AuthServerConfig<Role extends string> = {
  /** The Better Auth instance, or a function that makes it on first use. */
  auth: NoInfer<AuthInstance<Role> | (() => AuthInstance<Role> | Promise<AuthInstance<Role>>)>
  /** The current request's headers (TanStack Start: `getRequestHeaders`). */
  headers: () => Headers
  /** From `defineRoles`. */
  roleOf: (stored: string | null | undefined) => Role
  /** From `defineRoles`: who may open the admin panel. */
  canOpenAdmin: (stored: string | null | undefined) => boolean
  /** Required: the rate-limit store (Better Auth's `customStorage`: `counterRateLimit(…)` or `memoryRateLimit()`), or `'off'` for E2E. */
  rateLimit: AuthServerRateLimit
  /** A new placeholder address's random part (Hermes has no global crypto; servers keep the default). */
  randomId?: () => string
}

/**
 * The live check's answer while someone types a new username: `free`, `taken` (by an account, reserved
 * or held), `same` (already theirs) or `invalid` with Better Auth's code (USERNAME_TOO_SHORT…).
 */
export type UsernameCheck =
  | { ok: true; state: 'free' | 'taken' | 'same' }
  | { ok: true; state: 'invalid'; code: string }
  | { ok: false; code: string; retryAfter?: number }

const PROBLEM_CODES = { 'too-short': 'USERNAME_TOO_SHORT', 'too-long': 'USERNAME_TOO_LONG', characters: 'INVALID_USERNAME' } as const
const INVALID_USERNAME_CODES: ReadonlySet<string> = new Set(Object.values(PROBLEM_CODES))

/** A passkey as an account page shows it. */
export type PasskeyRow = { id: string; name: string | null; createdAt: string }

/** One row of the admin's user list. `email` is null for an account made without one. */
export type AdminUserRow<Role extends string = string> = {
  id: string
  name: string
  username: string
  email: string | null
  role: Role
  banned: boolean
  createdAt: string
}

/** A password nobody chose: 18 random bytes as base64url (24 characters). */
export function temporaryPassword(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
}

const iso = (value: Date | string) => new Date(value).toISOString()

/** The account functions for one app. Every function reads the current request's headers itself. */
export function authServer<Role extends string>(config: AuthServerConfig<Role>) {
  if (config.rateLimit === 'off') {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
    if (env.NODE_ENV === 'production' && env.E2E !== '1')
      throw new Error("authServer: rateLimit 'off' on a production server. It is for E2E runs only (E2E=1).")
    console.warn("authServer: rate limits are off (rateLimit: 'off'). Only E2E runs may do this.")
  }
  const instance = ask(() => (typeof config.auth === 'function' ? config.auth() : config.auth))
  const api = Effect.map(instance, (auth) => auth.api)
  /** Better Auth's API and this request's headers. */
  const request = Effect.gen(function* () {
    return { auth: yield* api, headers: config.headers() }
  })

  /**
   * Counts one attempt at `path` (a key of RATE_LIMIT_RULES) from this request's address, and on each
   * of `also` (for example the account being signed in to). Refused when any count is over.
   */
  let warnedNoIp = false
  const limited = Effect.fnUntraced(function* (path: keyof typeof RATE_LIMIT_RULES, also: readonly string[] = []) {
    const { rateLimit } = config
    if (rateLimit === 'off') return
    const rule = RATE_LIMIT_RULES[path]
    const headers = config.headers()
    const ip = getIP(headers, (yield* instance).options)
    const keys = [...(ip ? [`${ip}|${path}`] : []), ...also.map((key) => `${key}|${path}`)]
    if (!ip && !warnedNoIp) {
      warnedNoIp = true
      console.warn("auth rate limit: no client address in this request's headers; check Better Auth's advanced.ipAddress.ipAddressHeaders")
    }
    // Without an address and nothing else to count on, one shared count: never unlimited.
    if (keys.length === 0) keys.push(`unknown|${path}`)
    let retryAfter = 0
    for (const key of keys) {
      const count = yield* ask(() => rateLimit.storage.consume(key, rule))
      if (!count.allowed) retryAfter = Math.max(retryAfter, count.retryAfter ?? rule.window)
    }
    if (retryAfter) return yield* Effect.fail(new Refused({ code: AUTH_SERVER_CODES.tooManyRequests, retryAfter }))
  })

  /** Read from the database, skipping Better Auth's 5-minute cookie cache. */
  const freshSession = Effect.gen(function* () {
    const { auth, headers } = yield* request
    return yield* ask(() => auth.getSession({ headers, query: { disableCookieCache: true } }))
  })
  const cachedViewer = Effect.gen(function* () {
    const { auth, headers } = yield* request
    return toAuthUser((yield* ask(() => auth.getSession({ headers })))?.user, config.roleOf)
  })
  const freshViewer = Effect.map(freshSession, (session) => toAuthUser(session?.user, config.roleOf))

  /** The signed-in person, or refused. */
  const signedIn = Effect.flatMap(freshViewer, (me) => (me ? Effect.succeed(me) : refuse(AUTH_SERVER_CODES.unauthorized)))
  /** The same, from the cookie's cache: enough where Better Auth itself asks again. */
  const signedInCached = Effect.flatMap(cachedViewer, (me) => (me ? Effect.succeed(me) : refuse(AUTH_SERVER_CODES.unauthorized)))

  /** How the signed-in person signs in: with a password (Better Auth's "credential") and/or Google. */
  const signInMethods = Effect.gen(function* () {
    const { auth, headers } = yield* request
    const accounts = yield* ask(() => auth.listUserAccounts({ headers }))
    const providers = new Set(accounts.map((account) => account.providerId))
    return { password: providers.has('credential'), google: providers.has('google') }
  })

  /** Better Auth's answer to a Google start: the address of Google's page, or a code. */
  const googleUrl = Effect.fnUntraced(function* (start: () => Promise<{ url?: string | undefined }>) {
    const { url } = yield* attempt(start)
    return url ? { ok: true as const, url } : yield* refuse(AUTH_SERVER_CODES.noRedirect)
  })

  /** Through `toAuthUser`, so a suspended admin is out at once, then `canOpenAdmin`. */
  const adminViewer = Effect.map(freshSession, (session) => {
    const user = toAuthUser(session?.user, config.roleOf)
    return user && config.canOpenAdmin(session?.user.role) ? user : null
  })

  /** Runs an admin action on another account: refused for a non-admin, or on the admin's own account. */
  const onOther = Effect.fnUntraced(function* (userId: string, action: (auth: AuthApi<Role>, headers: Headers) => Promise<unknown>) {
    const admin = yield* adminViewer
    if (!admin) return yield* refuse(AUTH_SERVER_CODES.unauthorized)
    if (admin.id === userId) return yield* refuse(AUTH_SERVER_CODES.self)
    const { auth, headers } = yield* request
    yield* attempt(() => action(auth, headers))
    return done()
  })

  /** What a passkey sign-in in this session allows. Nothing, without standardAuthOptions' rules. */
  const passkeyState = Effect.gen(function* (): Effect.gen.Return<RecentPasskey> {
    const nothing = { recent: false as const, code: PASSKEY_CODES.required }
    const auth = yield* api
    if (!auth.recentPasskeySignIn) return nothing
    const headers = config.headers()
    return (
      (yield* attempt(() => auth.recentPasskeySignIn?.({ headers })).pipe(Effect.catchTag('Refused', () => Effect.succeed(null)))) ??
      nothing
    )
  })

  /** Runs an answer to the address question: where to go next, or a code. */
  const answered = Effect.fnUntraced(function* (
    action: (auth: AuthApi<Role>, headers: Headers) => Promise<{ redirect: string }> | undefined,
  ) {
    const { auth, headers } = yield* request
    const next = yield* attempt(() => action(auth, headers))
    return next ? { ok: true as const, redirect: next.redirect } : yield* refuse(ADDRESS_CODES.expired)
  })

  const connectGoogleAddress = Effect.fnUntraced(function* (input: { password?: string | undefined }) {
    yield* limited('/google-address/connect')
    const { password } = input
    return yield* answered((auth, headers) => auth.googleAddressConnect?.({ body: password === undefined ? {} : { password }, headers }))
  })

  const newGoogleAddressAccount = Effect.gen(function* () {
    yield* limited('/google-address/new')
    return yield* answered((auth, headers) => auth.googleAddressNew?.({ headers }))
  })

  const signIn = Effect.fnUntraced(function* (input: { login: string; password: string }) {
    const login = input.login.trim()
    const byAddress = login.includes('@')
    // A placeholder address isn't the person's: it never signs in.
    if (byAddress && isPlaceholderEmail(login)) return yield* refuse(AUTH_SERVER_CODES.invalidLogin)
    yield* limited(byAddress ? '/sign-in/email' : '/sign-in/username')
    const { auth, headers } = yield* request
    yield* attempt(() =>
      byAddress
        ? auth.signInEmail({ body: { email: login, password: input.password }, headers })
        : auth.signInUsername({ body: { username: login, password: input.password }, headers }),
    )
    return done()
  })

  type SignUp = { username: string; password: string; email?: string | undefined; name?: string | undefined }
  const signUp = Effect.fnUntraced(function* (input: SignUp) {
    if (input.email && isPlaceholderEmail(input.email)) return yield* refuse('INVALID_EMAIL')
    const { auth, headers } = yield* request
    const { username, password } = input
    if (auth.signUpProblem) {
      // A try that is refused here isn't a sign-up. It counts with the live check too: this is no faster way to list usernames.
      yield* limited('/sign-up/tries')
      yield* limited('/is-username-available')
      const form = { username, password, ...(input.email ? { email: input.email } : {}), ...(input.name ? { name: input.name } : {}) }
      const problem = yield* attempt(() => auth.signUpProblem?.({ body: form, headers }))
      if (problem?.code) return yield* refuse(problem.code)
    }
    yield* limited('/sign-up/email')
    const email = input.email || placeholderEmail(config.randomId)
    const body = { name: input.name || username, username, email, password }
    yield* attempt(() => auth.signUpEmail({ body, headers })).pipe(
      // Better Auth's check of what was sent: every field is text by its type, so an address it can't read or an empty password.
      Effect.catchTag('Refused', (refused) =>
        refused.code === 'VALIDATION_ERROR' ? refuse(password ? 'INVALID_EMAIL' : 'PASSWORD_TOO_SHORT') : Effect.fail(refused),
      ),
    )
    return done()
  })

  /** A change to the signed-in person's own account, counted on their address and on the account. */
  const change = Effect.fnUntraced(function* (
    path: keyof typeof RATE_LIMIT_RULES,
    action: (auth: AuthApi<Role>, headers: Headers) => Promise<unknown>,
  ) {
    const me = yield* signedIn
    yield* limited(path, [`user:${me.id}`])
    const { auth, headers } = yield* request
    yield* attempt(() => action(auth, headers))
    return done()
  })

  const newPassword = Effect.fnUntraced(function* (input: { newPassword: string }) {
    const me = yield* signedIn
    yield* limited('/set-password', [`user:${me.id}`])
    const { auth, headers } = yield* request
    if (!auth.newPasswordByPasskey) return yield* refuse(PASSKEY_CODES.required)
    yield* attempt(() => auth.newPasswordByPasskey?.({ body: { newPassword: input.newPassword }, headers }))
    return done()
  })

  const checkUsername = Effect.fnUntraced(function* (input: { username: string }): Effect.fn.Return<UsernameCheck, Refused> {
    const me = yield* signedInCached
    const draft = usernameDraft(input.username, me.username)
    if (draft.state === 'same') return { ok: true, state: 'same' }
    if (draft.state === 'invalid') return { ok: true, state: 'invalid', code: PROBLEM_CODES[draft.problem] }
    yield* limited('/is-username-available', [`user:${me.id}`])
    const { auth, headers } = yield* request
    return yield* attempt(() => auth.isUsernameAvailable({ body: { username: draft.username }, headers })).pipe(
      Effect.map(({ available }): UsernameCheck => ({ ok: true, state: available ? 'free' : 'taken' })),
      Effect.catchTag('Refused', (refused) =>
        INVALID_USERNAME_CODES.has(refused.code)
          ? Effect.succeed<UsernameCheck>({ ok: true, state: 'invalid', code: refused.code })
          : Effect.fail(refused),
      ),
    )
  })

  const usernameStatus = Effect.gen(function* () {
    const auth = yield* api
    if (!auth.usernameChangeStatus || !(yield* cachedViewer)) return { nextChangeAt: null }
    const headers = config.headers()
    return (yield* ask(() => auth.usernameChangeStatus?.({ headers }))) ?? { nextChangeAt: null }
  })

  const passkeys = Effect.gen(function* (): Effect.gen.Return<PasskeyRow[]> {
    if (!(yield* cachedViewer)) return []
    const { auth, headers } = yield* request
    const rows = yield* ask(() => auth.listPasskeys({ headers }))
    return rows
      .map((row) => ({ id: row.id, name: row.name ?? null, createdAt: iso(row.createdAt) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  })

  const googleStartUrl = Effect.fnUntraced(function* (input: { redirect?: string | undefined; home: string; signInPath: string }) {
    yield* limited('/sign-in/social')
    const redirect = safeRedirect(input.redirect)
    const back = redirect ? `?redirect=${encodeURIComponent(redirect)}` : ''
    const { auth, headers } = yield* request
    const body = { provider: 'google' as const, callbackURL: redirect ?? input.home, errorCallbackURL: `${input.signInPath}${back}` }
    return yield* googleUrl(() => auth.signInSocial({ body, headers }))
  })

  const googleLinkUrl = Effect.fnUntraced(function* (input: { accountPath: string }) {
    const me = yield* signedInCached
    yield* limited('/sign-in/social', [`user:${me.id}`])
    const { accountPath } = input
    const { auth, headers } = yield* request
    const body = { provider: 'google' as const, callbackURL: `${accountPath}?connected=google`, errorCallbackURL: accountPath }
    return yield* googleUrl(() => auth.linkSocialAccount({ body, headers }))
  })

  const deleteOwnAccount = Effect.fnUntraced(function* (input: { password?: string | undefined }) {
    const { auth, headers } = yield* request
    const current = yield* ask(() => auth.getSession({ headers, query: { disableCookieCache: true } }))
    const me = toAuthUser(current?.user, config.roleOf)
    if (!current || !me) return yield* refuse(AUTH_SERVER_CODES.unauthorized)
    yield* limited('/delete-user', [`user:${me.id}`])
    let { password } = input
    if ((yield* signInMethods).password) {
      if (!password && !(yield* passkeyState).recent) return yield* refuse(AUTH_SERVER_CODES.passwordRequired)
    } else {
      const signedInAt = new Date(current.session.createdAt).getTime()
      if (!((yield* Clock.currentTimeMillis) - signedInAt < REAUTH_MINUTES * 60_000)) return yield* refuse(AUTH_SERVER_CODES.reauthRequired)
      password = undefined
    }
    yield* attempt(() => auth.deleteUser({ body: password ? { password } : {}, headers }))
    return done()
  })

  type UserList = { page: number; pageSize: number; search?: string | undefined }
  const listUsers = Effect.fnUntraced(function* (input: UserList) {
    if (!(yield* adminViewer)) return yield* refuse(AUTH_SERVER_CODES.unauthorized)
    const search = input.search?.trim()
    const { auth, headers } = yield* request
    const { pageSize } = input
    const offset = (Math.max(1, input.page) - 1) * pageSize
    type Query = Parameters<typeof auth.listUsers>[0]['query']
    const list = (limit: number, from: number, where: Partial<Query>) =>
      auth.listUsers({ headers, query: { limit, offset: from, sortBy: 'createdAt', sortDirection: 'desc', ...where } })
    const byAddress = search?.includes('@')
    const named: Partial<Query> = search
      ? { searchValue: search, searchField: byAddress ? 'email' : 'name', searchOperator: 'contains' }
      : {}
    // Kept in lower case; a search with anything else in it can't be part of one.
    const username = search && !byAddress && /^[\w.]+$/.test(search) ? search.toLowerCase() : null
    const result = yield* ask(async () => {
      if (username === null) return list(pageSize, offset, named)
      /**
       * Better Auth looks in one field, or for people who match two. So: those by name, those by username, and how many are both.
       * Everything up to this page is asked of each, since a page of the two together can hold any of them.
       */
      const called: Partial<Query> = { filterField: 'username', filterValue: username, filterOperator: 'contains' }
      const [names, usernames, both] = await Promise.all([
        list(offset + pageSize, 0, named),
        list(offset + pageSize, 0, called),
        list(1, 0, { ...named, ...called }),
      ])
      const newest = [...new Map([...names.users, ...usernames.users].map((user) => [user.id, user])).values()].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      return { users: newest.slice(offset, offset + pageSize), total: names.total + usernames.total - both.total }
    })
    const users = result.users.map((user): AdminUserRow<Role> => ({
      id: user.id,
      name: user.name,
      username: user.displayUsername || user.username || user.name,
      email: isPlaceholderEmail(user.email) ? null : user.email,
      role: config.roleOf(user.role),
      banned: Boolean(user.banned),
      createdAt: iso(user.createdAt),
    }))
    return { ok: true as const, total: result.total, users }
  })

  return {
    /**
     * The signed-in person, or null (also for a suspended account). `fresh` reads the session from the
     * database, skipping Better Auth's 5-minute cookie cache: after a change to the name or username, or
     * for a check that must see a ban at once.
     */
    viewer: async (options: { fresh?: boolean } = {}): Promise<AuthUser<Role> | null> => settle(options.fresh ? freshViewer : cachedViewer),

    /** How the signed-in person signs in: with a password (Better Auth's "credential") and/or Google. */
    signInMethods: (): Promise<{ password: boolean; google: boolean }> => settle(signInMethods),

    /**
     * After Google came back with ADDRESS_IN_USE (`authErrorCode`): the address to show in "An account already
     * uses this address. Is it yours?", or null when nothing waits in this browser any more.
     */
    googleAddress: (): Promise<{ email: string; canCreate: boolean } | null> =>
      settle(Effect.flatMap(request, ({ auth, headers }) => ask(async () => (await auth.googleAddress?.({ headers })) ?? null))),

    /** "Yes, it's mine": with its password, or with none right after a passkey sign-in to it. Then go to `redirect`. */
    connectGoogleAddress: (input: { password?: string | undefined }) => answer(connectGoogleAddress(input)),

    /** "No, or I can't get into it": a new account with this address. Then go to `redirect`. */
    newGoogleAddressAccount: () => answer(newGoogleAddressAccount),

    /** Whether to tell the signed-in person that their address was removed from this account (once: `addressNoticeSeen`). */
    addressNotice: (): Promise<boolean> =>
      settle(Effect.flatMap(request, ({ auth, headers }) => ask(async () => (await auth.addressNotice?.({ headers }))?.removed ?? false))),

    addressNoticeSeen: (): Promise<AuthResult> =>
      answer(
        Effect.map(
          Effect.flatMap(request, ({ auth, headers }) => attempt(async () => auth.addressNoticeSeen?.({ headers }))),
          done,
        ),
      ),

    /** Sign-in with a username or an email address, the same password either way. */
    signIn: (input: { login: string; password: string }): Promise<AuthResult> => answer(signIn(input)),

    /** Sign-up with a username, a password and, when given, an email address (else a placeholder, never shown or mailed). */
    signUp: (input: SignUp): Promise<AuthResult> => answer(signUp(input)),

    signOut: (): Promise<AuthResult> =>
      answer(
        Effect.map(
          Effect.flatMap(request, ({ auth, headers }) => attempt(() => auth.signOut({ headers }))),
          done,
        ),
      ),

    /** Changes the password and signs out the person's other devices. */
    changePassword: (input: { currentPassword: string; newPassword: string }): Promise<AuthResult> =>
      answer(
        change('/change-password', (auth, headers) =>
          auth.changePassword({
            body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
            headers,
          }),
        ),
      ),

    /**
     * Whether this session signed in with a passkey in the last `REAUTH_MINUTES`, so it may set a new password
     * (`newPassword`) or delete the account without the old password. If not, `code` says why (PASSKEY_CODES).
     */
    recentPasskey: (): Promise<RecentPasskey> => settle(passkeyState),

    /**
     * A new password for someone who forgot theirs, right after a passkey sign-in: the old one isn't asked.
     * Works once per sign-in, and signs out the person's other devices.
     */
    newPassword: (input: { newPassword: string }): Promise<AuthResult> => answer(newPassword(input)),

    /** A first password for an account made with Google (Better Auth refuses if it already has one). */
    setFirstPassword: (input: { newPassword: string }): Promise<AuthResult> =>
      answer(change('/set-password', (auth, headers) => auth.setPassword({ body: { newPassword: input.newPassword }, headers }))),

    /**
     * The live check while the signed-in person types a new username (call it after a short pause,
     * about 300 ms). Problems with the name itself are answered here without a lookup; the rest asks
     * Better Auth's /is-username-available, which counts against its rate limit (30 a minute, per
     * address and per account).
     */
    checkUsername: (input: { username: string }): Promise<UsernameCheck> => answer(checkUsername(input)),

    /**
     * Changes the signed-in person's username (Better Auth's /update-user). The display username
     * becomes the new one as typed. Refused when it is taken, reserved or held by someone else
     * (USERNAME_IS_ALREADY_TAKEN), when the last change was too recent (USERNAME_CHANGED_RECENTLY), or
     * when the app hasn't turned changes on (USERNAME_IS_IMMUTABLE). Read the viewer `fresh` afterwards.
     */
    changeUsername: (input: { username: string }): Promise<AuthResult> =>
      answer(
        change('/update-user', async (auth, headers) => {
          const username = input.username.trim()
          return auth.updateUser({ body: { username, displayUsername: username }, headers })
        }),
      ),

    /** When the signed-in person may change their username again (ISO), or null when they may now (or changes are off). */
    usernameStatus: (): Promise<{ nextChangeAt: string | null }> => settle(usernameStatus),

    /** The signed-in person's passkeys, newest first (empty when signed out). */
    passkeys: (): Promise<PasskeyRow[]> => settle(passkeys),

    /**
     * Removes one of the signed-in person's passkeys (Better Auth checks it is theirs). It takes a sign-in from the
     * last `REAUTH_MINUTES` (REAUTH_REQUIRED otherwise), not with a passkey added in the last 7 days.
     */
    removePasskey: (id: string): Promise<AuthResult> =>
      answer(
        Effect.map(
          Effect.flatMap(request, ({ auth, headers }) => attempt(() => auth.deletePasskey({ body: { id }, headers }))),
          done,
        ),
      ),

    /**
     * The address of Google's consent page for "Continue with Google". Google comes back to
     * /api/auth/callback/google, then to `redirect` (when it is a safe path on this site) or `home`;
     * errors go back to `signInPath` with `?error=` (and the redirect kept).
     */
    googleStartUrl: (input: { redirect?: string | undefined; home: string; signInPath: string }) => answer(googleStartUrl(input)),

    /**
     * Connects Google to the signed-in account. Comes back to `accountPath` with `?connected=google`,
     * or with `?error=` (another account has this Google account, or Google didn't confirm the address).
     */
    googleLinkUrl: (input: { accountPath: string }) => answer(googleLinkUrl(input)),

    /**
     * Deletes the signed-in person's account (the app's `beforeDeleteUser` removes what they saved).
     * The server decides from the account itself, never from what the page sends: an account with a
     * password must give it, or have signed in with a passkey within the last `REAUTH_MINUTES`
     * (`recentPasskey`); an account without one (made with Google) must have signed in within the
     * last `REAUTH_MINUTES` (REAUTH_REQUIRED otherwise: sign in with Google again, on the website or in
     * the app, then delete). A stolen session can't delete an account by typing its public username.
     */
    deleteOwnAccount: (input: { password?: string | undefined }): Promise<AuthResult> => answer(deleteOwnAccount(input)),

    admin: {
      /** The signed-in admin, or null (also when suspended). Always fresh: a ban must count before the cookie cache expires. */
      viewer: (): Promise<AuthUser<Role> | null> => settle(adminViewer),

      /**
       * One page of accounts, newest first. A search with "@" looks in addresses, anything else in
       * names and usernames. Placeholder addresses are never shown.
       */
      listUsers: (input: UserList): Promise<{ ok: true; total: number; users: AdminUserRow<Role>[] } | { ok: false; code: string }> =>
        answer(listUsers(input)),

      setRole: (input: { userId: string; role: Role }): Promise<AuthResult> =>
        answer(onOther(input.userId, (auth, headers) => auth.setRole({ body: { userId: input.userId, role: input.role }, headers }))),

      ban: (input: { userId: string; reason?: string | undefined }): Promise<AuthResult> =>
        answer(
          onOther(input.userId, (auth, headers) =>
            auth.banUser({ body: { userId: input.userId, ...(input.reason ? { banReason: input.reason } : {}) }, headers }),
          ),
        ),

      unban: (input: { userId: string }): Promise<AuthResult> =>
        answer(onOther(input.userId, (auth, headers) => auth.unbanUser({ body: { userId: input.userId }, headers }))),

      /**
       * A new random password for someone who forgot theirs (no reset emails): the admin passes it on
       * privately; shown once. Their sessions end, so only the new password signs in.
       */
      resetPassword: async (input: { userId: string }): Promise<{ ok: true; password: string } | { ok: false; code: string }> => {
        const password = temporaryPassword()
        const reset = onOther(input.userId, async (auth, headers) => {
          await auth.setUserPassword({ body: { userId: input.userId, newPassword: password }, headers })
          await auth.revokeUserSessions({ body: { userId: input.userId }, headers })
        })
        return answer(Effect.as(reset, { ok: true as const, password }))
      },
    },
  }
}

export type AuthServer<Role extends string> = ReturnType<typeof authServer<Role>>
