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
import { APIError, getIP } from 'better-auth/api'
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

export { REAUTH_MINUTES }

/** What an action answers: done, or Better Auth's code (or one of this module's) for the app to word. */
export type AuthResult = { ok: true } | { ok: false; code: string; retryAfter?: number }

/** Runs a Better Auth call: its APIError becomes `{ ok: false, code }`; any other error is thrown on. */
export async function authResult(action: () => Promise<unknown>): Promise<AuthResult> {
  try {
    await action()
    return { ok: true }
  } catch (error) {
    if (error instanceof APIError) return { ok: false, code: String(error.body?.code ?? error.status) }
    throw error
  }
}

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
  const instance = async (): Promise<AuthInstance<Role>> => (typeof config.auth === 'function' ? await config.auth() : config.auth)
  const api = async (): Promise<AuthApi<Role>> => (await instance()).api

  /**
   * Counts one attempt at `path` (a key of RATE_LIMIT_RULES) from this request's address, and on each
   * of `also` (for example the account being signed in to). Refused when any count is over.
   */
  let warnedNoIp = false
  async function limited(
    path: keyof typeof RATE_LIMIT_RULES,
    also: readonly string[] = [],
  ): Promise<{ ok: false; code: string; retryAfter: number } | null> {
    if (config.rateLimit === 'off') return null
    const rule = RATE_LIMIT_RULES[path]
    const ip = getIP(config.headers(), (await instance()).options)
    const keys = [...(ip ? [`${ip}|${path}`] : []), ...also.map((key) => `${key}|${path}`)]
    if (!ip && !warnedNoIp) {
      warnedNoIp = true
      console.warn("auth rate limit: no client address in this request's headers; check Better Auth's advanced.ipAddress.ipAddressHeaders")
    }
    // Without an address and nothing else to count on, one shared count: never unlimited.
    if (keys.length === 0) keys.push(`unknown|${path}`)
    let retryAfter = 0
    for (const key of keys) {
      const answer = await config.rateLimit.storage.consume(key, rule)
      if (!answer.allowed) retryAfter = Math.max(retryAfter, answer.retryAfter ?? rule.window)
    }
    return retryAfter ? { ok: false, code: AUTH_SERVER_CODES.tooManyRequests, retryAfter } : null
  }

  /**
   * The signed-in person, or null (also for a suspended account). `fresh` reads the session from the
   * database, skipping Better Auth's 5-minute cookie cache: after a change to the name or username, or
   * for a check that must see a ban at once.
   */
  async function viewer(options: { fresh?: boolean } = {}): Promise<AuthUser<Role> | null> {
    const session = await (
      await api()
    ).getSession({
      headers: config.headers(),
      ...(options.fresh ? { query: { disableCookieCache: true } } : {}),
    })
    return toAuthUser(session?.user, config.roleOf)
  }

  /** How the signed-in person signs in: with a password (Better Auth's "credential") and/or Google. */
  async function signInMethods(): Promise<{ password: boolean; google: boolean }> {
    const accounts = await (await api()).listUserAccounts({ headers: config.headers() })
    const providers = new Set(accounts.map((account) => account.providerId))
    return { password: providers.has('credential'), google: providers.has('google') }
  }

  /** Better Auth's answer to a Google start: the address of Google's page, or a code. */
  async function googleUrl(
    start: () => Promise<{ url?: string | undefined }>,
  ): Promise<{ ok: true; url: string } | { ok: false; code: string }> {
    try {
      const answer = await start()
      return answer.url ? { ok: true, url: answer.url } : { ok: false, code: AUTH_SERVER_CODES.noRedirect }
    } catch (error) {
      if (error instanceof APIError) return { ok: false, code: String(error.body?.code ?? error.status) }
      throw error
    }
  }

  /**
   * The signed-in admin, or null: through `toAuthUser`, so a suspended admin is out at once, then
   * `canOpenAdmin`. Reads the session fresh (a ban must count before the cookie cache expires).
   */
  async function adminViewer(): Promise<AuthUser<Role> | null> {
    const session = await (await api()).getSession({ headers: config.headers(), query: { disableCookieCache: true } })
    const user = toAuthUser(session?.user, config.roleOf)
    return user && config.canOpenAdmin(session?.user.role) ? user : null
  }

  /** Runs an admin action on another account: refused for a non-admin, or on the admin's own account. */
  async function onOther(userId: string, action: (api: AuthApi<Role>, headers: Headers) => Promise<unknown>): Promise<AuthResult> {
    const admin = await adminViewer()
    if (!admin) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
    if (admin.id === userId) return { ok: false, code: AUTH_SERVER_CODES.self }
    const auth = await api()
    const headers = config.headers()
    return authResult(() => action(auth, headers))
  }

  /** What a passkey sign-in in this session allows. Nothing, without standardAuthOptions' rules. */
  async function passkeyState(): Promise<RecentPasskey> {
    const nothing = { recent: false as const, code: PASSKEY_CODES.required }
    const auth = await api()
    if (!auth.recentPasskeySignIn) return nothing
    try {
      return await auth.recentPasskeySignIn({ headers: config.headers() })
    } catch (error) {
      if (error instanceof APIError) return nothing
      throw error
    }
  }

  /** Runs an answer to the address question: where to go next, or a code. */
  async function answered(
    action: (auth: AuthApi<Role>, headers: Headers) => Promise<{ redirect: string }> | undefined,
  ): Promise<{ ok: true; redirect: string } | { ok: false; code: string }> {
    try {
      const answer = await action(await api(), config.headers())
      return answer ? { ok: true, redirect: answer.redirect } : { ok: false, code: ADDRESS_CODES.expired }
    } catch (error) {
      if (error instanceof APIError) return { ok: false, code: String(error.body?.code ?? error.status) }
      throw error
    }
  }

  return {
    viewer,
    signInMethods,

    /**
     * After Google came back with ADDRESS_IN_USE (`authErrorCode`): the address to show in "An account already
     * uses this address. Is it yours?", or null when nothing waits in this browser any more.
     */
    async googleAddress(): Promise<{ email: string; canCreate: boolean } | null> {
      const auth = await api()
      return (await auth.googleAddress?.({ headers: config.headers() })) ?? null
    },

    /** "Yes, it's mine": with its password, or with none right after a passkey sign-in to it. Then go to `redirect`. */
    async connectGoogleAddress(input: { password?: string | undefined }) {
      const refused = await limited('/google-address/connect')
      if (refused) return refused
      const { password } = input
      return answered((auth, headers) => auth.googleAddressConnect?.({ body: password === undefined ? {} : { password }, headers }))
    },

    /** "No, or I can't get into it": a new account with this address. Then go to `redirect`. */
    async newGoogleAddressAccount() {
      const refused = await limited('/google-address/new')
      if (refused) return refused
      return answered((auth, headers) => auth.googleAddressNew?.({ headers }))
    },

    /** Whether to tell the signed-in person that their address was removed from this account (once: `addressNoticeSeen`). */
    async addressNotice(): Promise<boolean> {
      const auth = await api()
      return (await auth.addressNotice?.({ headers: config.headers() }))?.removed ?? false
    },

    async addressNoticeSeen(): Promise<AuthResult> {
      const auth = await api()
      return authResult(async () => auth.addressNoticeSeen?.({ headers: config.headers() }))
    },

    /** Sign-in with a username or an email address, the same password either way. */
    async signIn(input: { login: string; password: string }): Promise<AuthResult> {
      const login = input.login.trim()
      // A placeholder address isn't the person's: it never signs in.
      if (login.includes('@') && isPlaceholderEmail(login)) return { ok: false, code: AUTH_SERVER_CODES.invalidLogin }
      const refused = await limited(login.includes('@') ? '/sign-in/email' : '/sign-in/username', [])
      if (refused) return refused
      const auth = await api()
      const headers = config.headers()
      return authResult(() =>
        login.includes('@')
          ? auth.signInEmail({ body: { email: login, password: input.password }, headers })
          : auth.signInUsername({ body: { username: login, password: input.password }, headers }),
      )
    },

    /** Sign-up with a username, a password and, when given, an email address (else a placeholder, never shown or mailed). */
    async signUp(input: {
      username: string
      password: string
      email?: string | undefined
      name?: string | undefined
    }): Promise<AuthResult> {
      if (input.email && isPlaceholderEmail(input.email)) return { ok: false, code: 'INVALID_EMAIL' }
      const refused = await limited('/sign-up/email')
      if (refused) return refused
      const auth = await api()
      const email = input.email || placeholderEmail(config.randomId)
      return authResult(() =>
        auth.signUpEmail({
          body: { name: input.name || input.username, username: input.username, email, password: input.password },
          headers: config.headers(),
        }),
      )
    },

    async signOut(): Promise<AuthResult> {
      const auth = await api()
      return authResult(() => auth.signOut({ headers: config.headers() }))
    },

    /** Changes the password and signs out the person's other devices. */
    async changePassword(input: { currentPassword: string; newPassword: string }): Promise<AuthResult> {
      const me = await viewer({ fresh: true })
      if (!me) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
      const refused = await limited('/change-password', [`user:${me.id}`])
      if (refused) return refused
      const auth = await api()
      return authResult(() =>
        auth.changePassword({
          body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
          headers: config.headers(),
        }),
      )
    },

    /**
     * Whether this session signed in with a passkey in the last `REAUTH_MINUTES`, so it may set a new password
     * (`newPassword`) or delete the account without the old password. If not, `code` says why (PASSKEY_CODES).
     */
    async recentPasskey(): Promise<RecentPasskey> {
      return passkeyState()
    },

    /**
     * A new password for someone who forgot theirs, right after a passkey sign-in: the old one isn't asked.
     * Works once per sign-in, and signs out the person's other devices.
     */
    async newPassword(input: { newPassword: string }): Promise<AuthResult> {
      const me = await viewer({ fresh: true })
      if (!me) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
      const refused = await limited('/set-password', [`user:${me.id}`])
      if (refused) return refused
      const auth = await api()
      if (!auth.newPasswordByPasskey) return { ok: false, code: PASSKEY_CODES.required }
      return authResult(async () => auth.newPasswordByPasskey?.({ body: { newPassword: input.newPassword }, headers: config.headers() }))
    },

    /** A first password for an account made with Google (Better Auth refuses if it already has one). */
    async setFirstPassword(input: { newPassword: string }): Promise<AuthResult> {
      const me = await viewer({ fresh: true })
      if (!me) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
      const refused = await limited('/set-password', [`user:${me.id}`])
      if (refused) return refused
      const auth = await api()
      return authResult(() => auth.setPassword({ body: { newPassword: input.newPassword }, headers: config.headers() }))
    },

    /**
     * The live check while the signed-in person types a new username (call it after a short pause,
     * about 300 ms). Problems with the name itself are answered here without a lookup; the rest asks
     * Better Auth's /is-username-available, which counts against its rate limit (30 a minute, per
     * address and per account).
     */
    async checkUsername(input: { username: string }): Promise<UsernameCheck> {
      const me = await viewer()
      if (!me) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
      const draft = usernameDraft(input.username, me.username)
      if (draft.state === 'same') return { ok: true, state: 'same' }
      if (draft.state === 'invalid') return { ok: true, state: 'invalid', code: PROBLEM_CODES[draft.problem] }
      const refused = await limited('/is-username-available', [`user:${me.id}`])
      if (refused) return refused
      const auth = await api()
      try {
        const answer = await auth.isUsernameAvailable({ body: { username: draft.username }, headers: config.headers() })
        return { ok: true, state: answer.available ? 'free' : 'taken' }
      } catch (error) {
        if (error instanceof APIError) {
          const code = String(error.body?.code ?? error.status)
          return INVALID_USERNAME_CODES.has(code) ? { ok: true, state: 'invalid', code } : { ok: false, code }
        }
        throw error
      }
    },

    /**
     * Changes the signed-in person's username (Better Auth's /update-user). The display username
     * becomes the new one as typed. Refused when it is taken, reserved or held by someone else
     * (USERNAME_IS_ALREADY_TAKEN), when the last change was too recent (USERNAME_CHANGED_RECENTLY), or
     * when the app hasn't turned changes on (USERNAME_IS_IMMUTABLE). Read the viewer `fresh` afterwards.
     */
    async changeUsername(input: { username: string }): Promise<AuthResult> {
      const me = await viewer({ fresh: true })
      if (!me) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
      const refused = await limited('/update-user', [`user:${me.id}`])
      if (refused) return refused
      const username = input.username.trim()
      const auth = await api()
      return authResult(() => auth.updateUser({ body: { username, displayUsername: username }, headers: config.headers() }))
    },

    /** When the signed-in person may change their username again (ISO), or null when they may now (or changes are off). */
    async usernameStatus(): Promise<{ nextChangeAt: string | null }> {
      const auth = await api()
      if (!auth.usernameChangeStatus || !(await viewer())) return { nextChangeAt: null }
      return auth.usernameChangeStatus({ headers: config.headers() })
    },

    /** The signed-in person's passkeys, newest first (empty when signed out). */
    async passkeys(): Promise<PasskeyRow[]> {
      if (!(await viewer())) return []
      const rows = await (await api()).listPasskeys({ headers: config.headers() })
      return rows
        .map((row) => ({ id: row.id, name: row.name ?? null, createdAt: iso(row.createdAt) }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },

    /**
     * Removes one of the signed-in person's passkeys (Better Auth checks it is theirs). It takes a sign-in from the
     * last `REAUTH_MINUTES` (REAUTH_REQUIRED otherwise), not with a passkey added in the last 7 days.
     */
    async removePasskey(id: string): Promise<AuthResult> {
      const auth = await api()
      return authResult(() => auth.deletePasskey({ body: { id }, headers: config.headers() }))
    },

    /**
     * The address of Google's consent page for "Continue with Google". Google comes back to
     * /api/auth/callback/google, then to `redirect` (when it is a safe path on this site) or `home`;
     * errors go back to `signInPath` with `?error=` (and the redirect kept).
     */
    async googleStartUrl(input: { redirect?: string | undefined; home: string; signInPath: string }) {
      const refused = await limited('/sign-in/social')
      if (refused) return refused
      const redirect = safeRedirect(input.redirect)
      const back = redirect ? `?redirect=${encodeURIComponent(redirect)}` : ''
      const auth = await api()
      return googleUrl(() =>
        auth.signInSocial({
          body: { provider: 'google', callbackURL: redirect ?? input.home, errorCallbackURL: `${input.signInPath}${back}` },
          headers: config.headers(),
        }),
      )
    },

    /**
     * Connects Google to the signed-in account. Comes back to `accountPath` with `?connected=google`,
     * or with `?error=` (another account has this Google account, or Google didn't confirm the address).
     */
    async googleLinkUrl(input: { accountPath: string }) {
      const me = await viewer()
      if (!me) return { ok: false as const, code: AUTH_SERVER_CODES.unauthorized }
      const refused = await limited('/sign-in/social', [`user:${me.id}`])
      if (refused) return refused
      const auth = await api()
      return googleUrl(() =>
        auth.linkSocialAccount({
          body: { provider: 'google', callbackURL: `${input.accountPath}?connected=google`, errorCallbackURL: input.accountPath },
          headers: config.headers(),
        }),
      )
    },

    /**
     * Deletes the signed-in person's account (the app's `beforeDeleteUser` removes what they saved).
     * The server decides from the account itself, never from what the page sends: an account with a
     * password must give it, or have signed in with a passkey within the last `REAUTH_MINUTES`
     * (`recentPasskey`); an account without one (made with Google) must have signed in within the
     * last `REAUTH_MINUTES` (REAUTH_REQUIRED otherwise: sign in with Google again, on the website or in
     * the app, then delete). A stolen session can't delete an account by typing its public username.
     */
    async deleteOwnAccount(input: { password?: string | undefined }): Promise<AuthResult> {
      const auth = await api()
      const headers = config.headers()
      const current = await auth.getSession({ headers, query: { disableCookieCache: true } })
      const me = toAuthUser(current?.user, config.roleOf)
      if (!current || !me) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
      const refused = await limited('/delete-user', [`user:${me.id}`])
      if (refused) return refused
      if ((await signInMethods()).password) {
        const password = input.password
        if (password) return authResult(() => auth.deleteUser({ body: { password }, headers }))
        if (!(await passkeyState()).recent) return { ok: false, code: AUTH_SERVER_CODES.passwordRequired }
        return authResult(() => auth.deleteUser({ body: {}, headers }))
      }
      const signedInAt = new Date(current.session.createdAt).getTime()
      if (!(Date.now() - signedInAt < REAUTH_MINUTES * 60_000)) return { ok: false, code: AUTH_SERVER_CODES.reauthRequired }
      return authResult(() => auth.deleteUser({ body: {}, headers }))
    },

    admin: {
      /** The signed-in admin, or null (also when suspended). */
      viewer: adminViewer,

      /**
       * One page of accounts, newest first. A search with "@" looks in addresses, anything else in
       * names (an account's name is its username when made with one). Placeholder addresses are never shown.
       */
      async listUsers(input: {
        page: number
        pageSize: number
        search?: string | undefined
      }): Promise<{ ok: true; total: number; users: AdminUserRow<Role>[] } | { ok: false; code: string }> {
        if (!(await adminViewer())) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
        const search = input.search?.trim()
        const result = await (
          await api()
        ).listUsers({
          headers: config.headers(),
          query: {
            limit: input.pageSize,
            offset: (Math.max(1, input.page) - 1) * input.pageSize,
            sortBy: 'createdAt',
            sortDirection: 'desc',
            ...(search ? { searchValue: search, searchField: search.includes('@') ? 'email' : 'name', searchOperator: 'contains' } : {}),
          },
        })
        return {
          ok: true,
          total: result.total,
          users: result.users.map((user) => ({
            id: user.id,
            name: user.name,
            username: user.displayUsername || user.username || user.name,
            email: isPlaceholderEmail(user.email) ? null : user.email,
            role: config.roleOf(user.role),
            banned: Boolean(user.banned),
            createdAt: iso(user.createdAt),
          })),
        }
      },

      setRole: (input: { userId: string; role: Role }) =>
        onOther(input.userId, (auth, headers) => auth.setRole({ body: { userId: input.userId, role: input.role }, headers })),

      ban: (input: { userId: string; reason?: string | undefined }) =>
        onOther(input.userId, (auth, headers) =>
          auth.banUser({ body: { userId: input.userId, ...(input.reason ? { banReason: input.reason } : {}) }, headers }),
        ),

      unban: (input: { userId: string }) =>
        onOther(input.userId, (auth, headers) => auth.unbanUser({ body: { userId: input.userId }, headers })),

      /**
       * A new random password for someone who forgot theirs (no reset emails): the admin passes it on
       * privately; shown once. Their sessions end, so only the new password signs in.
       */
      async resetPassword(input: { userId: string }): Promise<{ ok: true; password: string } | { ok: false; code: string }> {
        const password = temporaryPassword()
        const result = await onOther(input.userId, async (auth, headers) => {
          await auth.setUserPassword({ body: { userId: input.userId, newPassword: password }, headers })
          await auth.revokeUserSessions({ body: { userId: input.userId }, headers })
        })
        return result.ok ? { ok: true, password } : result
      },
    },
  }
}

export type AuthServer<Role extends string> = ReturnType<typeof authServer<Role>>
