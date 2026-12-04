/**
 * The server side of accounts, the same in every app: sign-in, sign-up, password and passkeys,
 * Google, deleting one's own account and the admin's user management. Framework-free: give it the
 * Better Auth instance and a way to read the request's headers, and call its functions from server
 * functions or oRPC procedures. Answers are codes (`{ ok: false, code }`), never English: the app
 * words them in its own languages.
 *
 *   import { authServer } from '@jgb-solutions/kit/auth/server'
 *   const accounts = authServer({ auth: getAuth, headers: getRequestHeaders, roleOf, canOpenAdmin })
 *   export const signIn = createServerFn({ method: 'POST' }).validator(…).handler(({ data }) => accounts.signIn(data))
 */
import { APIError } from 'better-auth/api'
import { type SessionUser, toAuthUser } from '../auth'
import { type AuthUser, isPlaceholderEmail, placeholderEmail, safeRedirect } from './rules'

/** What an action answers: done, or Better Auth's code (or one of this module's) for the app to word. */
export type AuthResult = { ok: true } | { ok: false; code: string }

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
  /** Deleting an account with a password, without giving it. */
  passwordRequired: 'INVALID_PASSWORD',
  /** Deleting an account without a password: the typed username didn't match. */
  confirmUsername: 'CONFIRM_USERNAME',
  /** Sign-in with an account's placeholder address (it isn't a real one). */
  invalidLogin: 'INVALID_EMAIL_OR_PASSWORD',
  /** Better Auth answered a Google start without an address to go to. */
  noRedirect: 'NO_REDIRECT_URL',
  /** An admin acting on their own account (role, ban, password reset): they use their account page. */
  self: 'CANNOT_ACT_ON_SELF',
} as const

type Headers_ = Headers
type Call<Body> = { body: Body; headers: Headers_ }

/**
 * The part of Better Auth's `auth.api` this module calls (the standard preset's plugins: username,
 * passkey, admin, bearer). Declared here so any app's instance fits, whatever its roles and options.
 */
export type AuthApi<Role extends string = string> = {
  getSession(input: { headers: Headers_; query?: { disableCookieCache?: boolean } }): Promise<{ user: SessionUser } | null>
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

/** Anything with Better Auth's `api` (the instance itself). */
export type AuthInstance<Role extends string = string> = { api: AuthApi<Role> }

export type AuthServerConfig<Role extends string> = {
  /** The Better Auth instance, or a function that makes it on first use. */
  auth: NoInfer<AuthInstance<Role> | (() => AuthInstance<Role> | Promise<AuthInstance<Role>>)>
  /** The current request's headers (TanStack Start: `getRequestHeaders`). */
  headers: () => Headers
  /** From `defineRoles`. */
  roleOf: (stored: string | null | undefined) => Role
  /** From `defineRoles`: who may open the admin panel. */
  canOpenAdmin: (stored: string | null | undefined) => boolean
  /** A new placeholder address's random part (Hermes has no global crypto; servers keep the default). */
  randomId?: () => string
}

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
  const api = async (): Promise<AuthApi<Role>> => (typeof config.auth === 'function' ? await config.auth() : config.auth).api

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

  return {
    viewer,
    signInMethods,

    /** Sign-in with a username or an email address, the same password either way. */
    async signIn(input: { login: string; password: string }): Promise<AuthResult> {
      const login = input.login.trim()
      // A placeholder address isn't the person's: it never signs in.
      if (login.includes('@') && isPlaceholderEmail(login)) return { ok: false, code: AUTH_SERVER_CODES.invalidLogin }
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
      const auth = await api()
      return authResult(() =>
        auth.changePassword({
          body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
          headers: config.headers(),
        }),
      )
    },

    /** A first password for an account made with Google (Better Auth refuses if it already has one). */
    async setFirstPassword(input: { newPassword: string }): Promise<AuthResult> {
      const auth = await api()
      return authResult(() => auth.setPassword({ body: { newPassword: input.newPassword }, headers: config.headers() }))
    },

    /** The signed-in person's passkeys, newest first (empty when signed out). */
    async passkeys(): Promise<PasskeyRow[]> {
      if (!(await viewer())) return []
      const rows = await (await api()).listPasskeys({ headers: config.headers() })
      return rows
        .map((row) => ({ id: row.id, name: row.name ?? null, createdAt: iso(row.createdAt) }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },

    /** Removes one of the signed-in person's passkeys (Better Auth checks it is theirs). */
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
      if (!(await viewer())) return { ok: false as const, code: AUTH_SERVER_CODES.unauthorized }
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
     * password must give it (without one, Better Auth deletes any account whose session is under a day
     * old); an account without one (made with Google) types its username, and Better Auth then asks for
     * a sign-in from the last day (SESSION_EXPIRED otherwise).
     */
    async deleteOwnAccount(input: { password?: string | undefined; confirmUsername?: string | undefined }): Promise<AuthResult> {
      const me = await viewer()
      if (!me) return { ok: false, code: AUTH_SERVER_CODES.unauthorized }
      const auth = await api()
      const headers = config.headers()
      if ((await signInMethods()).password) {
        const password = input.password
        if (!password) return { ok: false, code: AUTH_SERVER_CODES.passwordRequired }
        return authResult(() => auth.deleteUser({ body: { password }, headers }))
      }
      if (input.confirmUsername?.trim().toLowerCase() !== me.username.toLowerCase())
        return { ok: false, code: AUTH_SERVER_CODES.confirmUsername }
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
