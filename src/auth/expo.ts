/**
 * Sign-in for the mobile apps (Expo), against the website's Better Auth (`/api/auth`, with the bearer
 * plugin): the session comes back as a token, kept in the phone's secure storage and sent as
 * `Authorization: Bearer` with every RPC call. The server turns it into the same session as the
 * website's cookie.
 *
 * No dependencies: the app passes in what is native, so the same code runs in tests.
 *
 *   import * as SecureStore from 'expo-secure-store'
 *   import * as Passkeys from 'react-native-passkeys'
 *   export const auth = createMobileAuth({ origin: SITE_URL, storage: SecureStore, tokenKey: 'myapp.session', fetchMe })
 *   const session = useSyncExternalStore(auth.subscribe, auth.getSession)  // in a component
 *   await auth.signIn('maria', password)
 *   await auth.signInWithGoogle(idToken)     // from the app's Google Sign-In SDK
 *   await auth.signInWithPasskey(Passkeys)
 *   const rpc = createORPCClient(new RPCLink({ …, headers: auth.authHeaders }))
 *
 * Failures come back as codes (Better Auth's, such as INVALID_USERNAME_OR_PASSWORD; the kit's
 * ACCOUNT_NOT_LINKED and GOOGLE_ALREADY_LINKED from kit/auth/rules; or NETWORK, TOO_MANY_REQUESTS,
 * CANCELLED, NO_TOKEN, NO_RANDOM_ID): the app words them.
 */
import { ASK_ADDRESS_HEADER, authErrorCode, isPlaceholderEmail, placeholderEmail } from './rules'

/** What the app passes as `storage`: `expo-secure-store` has exactly this shape. */
export type SecureStorage = {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
  deleteItemAsync(key: string): Promise<void>
}

/** What the passkey calls need: `react-native-passkeys` has this shape (its methods take the options Better Auth sends). */
export type PasskeysModule = {
  get(request: unknown): Promise<unknown>
  create(request: unknown): Promise<unknown>
}

/**
 * The app's session. `unverified`: a saved token the server couldn't check (offline at launch). It
 * is never signed in: show signed-out or cached screens and call `restore()` again when back online.
 * A sign-in whose first check found no connection answers `{ ok: true }` and is `unverified` too.
 * The token is kept for that retry, and dropped as soon as the server says it is dead.
 */
export type MobileSession<U> = { status: 'loading' } | { status: 'out' } | { status: 'unverified' } | { status: 'in'; user: U }

/**
 * `notSaved`: signed in, but the phone's secure storage refused the token, so the next launch starts signed out.
 * An app may say so; one that doesn't know the field goes on as signed in.
 */
export type AuthResult = { ok: true; notSaved?: true } | No
/** `retryAfter`: with TOO_MANY_REQUESTS from a sign-in or sign-up, how many seconds to wait, when the server says so. */
type No = { ok: false; code: string; retryAfter?: number }

export type MobileAuthConfig<U> = {
  /** The website's origin, `https://…`: Better Auth checks sign-ins come from it. */
  origin: string
  storage: SecureStorage
  /** Where the token is kept in secure storage. */
  tokenKey: string
  /** The signed-in person, from the app's own RPC call; it throws `{ code: 'UNAUTHORIZED' }` for a dead token. */
  fetchMe: () => Promise<U>
  /** Runs after each sign-in (`firstTime`) and each launch with a saved session: syncing what the phone holds. */
  onSignedIn?: (firstTime: boolean) => Promise<void>
  /**
   * A random UUID, for the placeholder address of an account made without an email. Defaults to the
   * runtime's `crypto.randomUUID`, which React Native's Hermes doesn't have: pass expo-crypto's
   * `randomUUID` there. Without either, signUp without an email answers `NO_RANDOM_ID`.
   */
  randomId?: () => string
  /** For tests. */
  fetch?: typeof fetch
}

type Opened = { ok: true; token: string } | No

function codeOf(body: unknown, fallback: string): string {
  return authErrorCode(body) || fallback
}

function isUnauthorized(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'UNAUTHORIZED'
}

export function createMobileAuth<U>(config: MobileAuthConfig<U>) {
  const doFetch = config.fetch ?? fetch
  let token: string | null = null
  let session: MobileSession<U> = { status: 'loading' }
  /** Goes up with every sign-in and sign-out, so an answer about an earlier session is told apart and dropped. */
  let turn = 0
  /** The `fetchMe` calls that haven't answered yet, each with the turn it asks about. */
  const checking = new Set<{ turn: number }>()
  /** The turn of a sign-in the server couldn't confirm yet: `onSignedIn(true)` still has to run for it. */
  let firstTimeDue: number | null = null
  let writes: Promise<unknown> = Promise.resolve()
  const listeners = new Set<() => void>()

  function set(next: MobileSession<U>) {
    session = next
    for (const listener of listeners) listener()
  }

  /** Changes to the storage, one after the other: a sign-out never overtakes the sign-in before it. False when refused. */
  function write(change: () => Promise<void>): Promise<boolean> {
    const done = writes.then(change).then(
      () => true,
      () => false,
    )
    writes = done
    return done
  }

  async function forget() {
    turn += 1
    token = null
    set({ status: 'out' })
    await write(() => config.storage.deleteItemAsync(config.tokenKey))
  }

  /** Who is signed in, for the token of this turn. `late` when the session changed while the server was answering. */
  async function check(): Promise<'in' | 'dead' | 'unreachable' | 'late'> {
    const mine = turn
    const asked = { turn: mine }
    let user: U
    checking.add(asked)
    try {
      user = await config.fetchMe()
    } catch (error) {
      if (turn !== mine) return 'late'
      if (isUnauthorized(error)) {
        await forget()
        return 'dead'
      }
      set({ status: 'unverified' })
      return 'unreachable'
    } finally {
      checking.delete(asked)
    }
    if (turn !== mine) return 'late'
    set({ status: 'in', user })
    return 'in'
  }

  /** The header the RPC client adds: the session's token, when signed in. */
  function authHeaders(): Record<string, string> {
    return token ? { authorization: `Bearer ${token}` } : {}
  }

  /** A call to Better Auth, the way the website's server makes one; the passkey challenge rides on a cookie. */
  async function call(
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<{ response: Response; body: unknown }> {
    const response = await doFetch(`${config.origin}/api/auth${path}`, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: { 'content-type': 'application/json', origin: config.origin, ...authHeaders(), ...init.headers },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    })
    return { response, body: await response.json().catch(() => null) }
  }

  /**
   * Starts a session from a token Better Auth gave. The server has signed them in by then (and made the account), so only its own
   * "no" undoes it: when it can't be reached the token stays, the session is `unverified`, and `restore()` finishes the sign-in.
   */
  async function start(newToken: string): Promise<AuthResult> {
    turn += 1
    const mine = turn
    token = newToken
    firstTimeDue = mine
    const saved = await write(() => config.storage.setItemAsync(config.tokenKey, newToken))
    // Not the token of an earlier session either: the next launch would open that one.
    if (!saved && turn === mine) await write(() => config.storage.deleteItemAsync(config.tokenKey))
    const found = turn === mine ? await check() : 'late'
    if (found === 'dead' || (found === 'late' && !token)) return { ok: false, code: 'NO_SESSION' }
    // Unless a restore() at the same moment ran it already.
    if (found === 'in' && firstTimeDue === mine) {
      firstTimeDue = null
      await config.onSignedIn?.(true).catch(() => {})
    }
    return saved ? { ok: true } : { ok: true, notSaved: true }
  }

  /** POSTs a sign-in or sign-up: the session's token, from the `set-auth-token` header it answers with. */
  async function tokenFrom(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Opened> {
    try {
      const { response, body: answer } = await call(path, { method: 'POST', body, headers })
      if (response.status === 429) {
        const seconds = Number(response.headers.get('x-retry-after'))
        return { ok: false, code: 'TOO_MANY_REQUESTS', ...(seconds > 0 ? { retryAfter: seconds } : {}) }
      }
      const newToken = response.headers.get('set-auth-token')
      if (response.ok && newToken) return { ok: true, token: newToken }
      return { ok: false, code: codeOf(answer, response.ok ? 'NO_TOKEN' : String(response.status)) }
    } catch {
      return { ok: false, code: 'NETWORK' }
    }
  }

  async function signInWith(path: string, body: unknown, headers?: Record<string, string>): Promise<AuthResult> {
    const opened = await tokenFrom(path, body, headers)
    return opened.ok ? start(opened.token) : opened
  }

  /** The session a passkey opens. The caller decides whether it becomes this app's. */
  async function passkeyToken(passkeys: PasskeysModule): Promise<Opened> {
    const made = await passkeySheet('/passkey/generate-authenticate-options', (options) => passkeys.get(options))
    return made.ok ? tokenFrom('/passkey/verify-authentication', { response: made.credential }) : made
  }

  /** The server's options, then the phone's passkey sheet. Only the sheet can be CANCELLED: a call that fails is NETWORK. */
  async function passkeySheet(
    path: string,
    open: (options: unknown) => Promise<unknown>,
  ): Promise<{ ok: true; credential: unknown } | { ok: false; code: string }> {
    let options: Awaited<ReturnType<typeof call>>
    try {
      options = await call(path)
    } catch {
      return { ok: false, code: 'NETWORK' }
    }
    if (!options.response.ok) return { ok: false, code: codeOf(options.body, String(options.response.status)) }
    try {
      const credential = await open(options.body)
      return credential ? { ok: true, credential } : { ok: false, code: 'CANCELLED' }
    } catch {
      return { ok: false, code: 'CANCELLED' }
    }
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSession: (): MobileSession<U> => session,
    authHeaders,

    /**
     * At launch, and again when back online: the saved token, checked with the server. A dead token
     * is dropped; when the server can't be reached the session is `unverified`, never signed in.
     */
    async restore(): Promise<void> {
      const mine = turn
      if (!token) {
        const saved = await config.storage.getItemAsync(config.tokenKey).catch(() => null)
        if (turn !== mine) return
        token = saved
      }
      if (!token) return set({ status: 'out' })
      if ((await check()) !== 'in') return
      const firstTime = firstTimeDue === mine
      firstTimeDue = null
      void config.onSignedIn?.(firstTime).catch(() => {})
    },

    /**
     * For the app's RPC client's error interceptor: an UNAUTHORIZED answer to any call means the
     * token is dead (expired, revoked, account deleted), so it is forgotten at once. True when it was.
     *
     * `sent` is what `authHeaders()` gave when the call was made. With it, a late answer to a call
     * from before a new sign-in leaves the new session alone.
     */
    async handleUnauthorized(error: unknown, sent?: Readonly<Record<string, string>>): Promise<boolean> {
      if (!isUnauthorized(error) || !token) return false
      if (sent && sent.authorization !== authHeaders().authorization) return false
      // Without `sent`, this may be the answer about the session before: a token that is dead too is found by its own next call.
      if (!sent && [...checking].some((asked) => asked.turn !== turn)) return false
      await forget()
      return true
    },

    /** A username or an email address, and the password. */
    signIn(login: string, password: string): Promise<AuthResult> {
      const value = login.trim().toLowerCase()
      if (!value || !password) return Promise.resolve({ ok: false, code: 'MISSING_FIELDS' })
      if (value.includes('@') && isPlaceholderEmail(value)) return Promise.resolve({ ok: false, code: 'INVALID_EMAIL_OR_PASSWORD' })
      return value.includes('@')
        ? signInWith('/sign-in/email', { email: value, password })
        : signInWith('/sign-in/username', { username: value, password })
    },

    /** A new account. Without an email address, the placeholder the website uses (never shown or mailed). */
    signUp(input: { username: string; password: string; email?: string; name?: string }): Promise<AuthResult> {
      const username = input.username.trim().toLowerCase()
      const randomId =
        config.randomId ?? (typeof globalThis.crypto?.randomUUID === 'function' ? () => globalThis.crypto.randomUUID() : null)
      const email = input.email?.trim() || (randomId ? placeholderEmail(randomId) : null)
      if (!email) return Promise.resolve({ ok: false, code: 'NO_RANDOM_ID' })
      return signInWith('/sign-up/email', { name: input.name?.trim() || username, username, email, password: input.password })
    },

    /**
     * A single-use nonce from the server (kit's googleIdTokenNonce), for Google's sheet and then
     * `signInWithGoogle` / `linkGoogle`: a stolen ID token can't be replayed. Without one the answer
     * says why, for the app's error tracker: NONCE_UNAVAILABLE (a server without the plugin), NETWORK,
     * TOO_MANY_REQUESTS or the server's code. While the server's mode is 'optional' the app may go on
     * without a nonce; once it is 'required' that sign-in will be refused.
     */
    async googleNonce(): Promise<{ ok: true; nonce: string } | { ok: false; code: string }> {
      try {
        const { response, body } = await call('/google/nonce', { method: 'POST', body: {} })
        if (response.status === 404) return { ok: false, code: 'NONCE_UNAVAILABLE' }
        if (response.status === 429) return { ok: false, code: 'TOO_MANY_REQUESTS' }
        const nonce = response.ok && typeof body === 'object' && body !== null && 'nonce' in body ? body.nonce : null
        if (typeof nonce === 'string' && nonce) return { ok: true, nonce }
        return { ok: false, code: codeOf(body, response.ok ? 'NO_NONCE' : String(response.status)) }
      } catch {
        return { ok: false, code: 'NETWORK' }
      }
    },

    /**
     * "Continue with Google" with the ID token from the app's Google Sign-In SDK. Better Auth checks it
     * with Google (its audience must be one of GOOGLE_CLIENT_ID or GOOGLE_MOBILE_CLIENT_IDS) and signs
     * in, links or creates the account by the server's rules.
     * `askAddress`: only in an app that can then show "An account already uses this address. Is it yours?" when the answer is
     * ADDRESS_IN_USE (`googleAddress`, and the two answers below). The server must allow it: `askAddressOwner: { phone: true }`.
     * It takes a nonce (`googleNonce`). Without all three, ACCOUNT_NOT_LINKED, as always.
     */
    signInWithGoogle(idToken: string, options: { nonce?: string; askAddress?: boolean } = {}): Promise<AuthResult> {
      return signInWith(
        '/sign-in/social',
        {
          provider: 'google',
          disableRedirect: true,
          idToken: { token: idToken, ...(options.nonce ? { nonce: options.nonce } : {}) },
        },
        options.askAddress ? { [ASK_ADDRESS_HEADER]: '1' } : {},
      )
    },

    /** After ADDRESS_IN_USE: the address, and whether "No" can make a new account. Null when nothing waits any more (10 minutes), or the server can't be reached. */
    async googleAddress(): Promise<{ email: string; canCreate: boolean } | null> {
      const { body } = await call('/google-address').catch(() => ({ body: null }))
      if (typeof body !== 'object' || body === null || !('email' in body) || typeof body.email !== 'string') return null
      return { email: body.email, canCreate: 'canCreate' in body && body.canCreate === true }
    },

    /** "Yes, it's mine", with the account's password or its passkey. Google is connected to it, and this phone is signed in. */
    async connectGoogleAddress(proof: { password: string } | { passkeys: PasskeysModule }): Promise<AuthResult> {
      if ('password' in proof) return signInWith('/google-address/connect', { password: proof.password })
      const opened = await passkeyToken(proof.passkeys)
      if (!opened.ok) return opened
      // A session that only proves who answers: it is never this app's, and the server ends it when Google is connected
      const headers = { authorization: `Bearer ${opened.token}` }
      const answer = await signInWith('/google-address/connect', {}, headers)
      if (!answer.ok) await call('/sign-out', { method: 'POST', headers }).catch(() => {})
      return answer
    },

    /** "No, or I can't get into it": a new account with that address, signed in here. The other one keeps everything else. */
    newGoogleAddressAccount: (): Promise<AuthResult> => signInWith('/google-address/new', {}),

    /**
     * Connects Google to the signed-in account (its account page), with an ID token from the app's
     * Google Sign-In SDK: afterwards "Continue with Google" signs into this account. The Google address
     * may differ from the account's. Every session of the account stays.
     */
    async linkGoogle(idToken: string, options: { nonce?: string } = {}): Promise<AuthResult> {
      if (!token) return { ok: false, code: 'NO_SESSION' }
      try {
        const { response, body } = await call('/link-social', {
          method: 'POST',
          body: {
            provider: 'google',
            disableRedirect: true,
            idToken: { token: idToken, ...(options.nonce ? { nonce: options.nonce } : {}) },
          },
        })
        if (response.status === 429) return { ok: false, code: 'TOO_MANY_REQUESTS' }
        return response.ok ? { ok: true } : { ok: false, code: codeOf(body, String(response.status)) }
      } catch {
        return { ok: false, code: 'NETWORK' }
      }
    },

    /** Signs in with a passkey saved on the phone (or in the person's Google or Apple account). */
    async signInWithPasskey(passkeys: PasskeysModule): Promise<AuthResult> {
      const opened = await passkeyToken(passkeys)
      return opened.ok ? start(opened.token) : opened
    },

    /** Adds a passkey to the signed-in account: the way back in if the password is forgotten. */
    async addPasskey(passkeys: PasskeysModule, name: string): Promise<AuthResult> {
      const made = await passkeySheet('/passkey/generate-register-options', (options) => passkeys.create(options))
      if (!made.ok) return made
      try {
        const verified = await call('/passkey/verify-registration', { method: 'POST', body: { response: made.credential, name } })
        return verified.response.ok ? { ok: true } : { ok: false, code: codeOf(verified.body, String(verified.response.status)) }
      } catch {
        return { ok: false, code: 'NETWORK' }
      }
    },

    /** Ends the session on the server too, then forgets it. */
    async signOut(): Promise<void> {
      const mine = turn
      if (token) await call('/sign-out', { method: 'POST' }).catch(() => {})
      // Signed in again while the server was slow to answer: that session stays.
      if (turn === mine) await forget()
    },

    /** Forgets the session without calling the server: after the account was deleted. */
    forget,
  }
}

export type MobileAuth<U> = ReturnType<typeof createMobileAuth<U>>

/**
 * The native Google account sheet: a module with `signIn(serverClientId)` answering Google's ID token
 * (Android's Credential Manager), rejecting with `error.code` ERR_CANCELLED, ERR_NO_ACCOUNT or another.
 */
export type GoogleCredentialModule = { signIn(serverClientId: string, nonce?: string): Promise<{ idToken: string }> }

export type GoogleTokenResult =
  | { ok: true; idToken: string }
  | { ok: false; code: 'CANCELLED' | 'NO_GOOGLE_ACCOUNT' | 'GOOGLE_UNAVAILABLE' }
  /** `detail` (the native code and message) is for the error tracker, never for the screen. */
  | { ok: false; code: 'GOOGLE_FAILED'; detail: string }

/**
 * Google's ID token from the phone's account sheet, for `signInWithGoogle` or `linkGoogle`, with the
 * nonce from `auth.googleNonce()` when there is one:
 *
 *   const nonce = await auth.googleNonce() // report a failure's code to the error tracker
 *   const google = await googleIdToken(GoogleModule, webClientId, nonce.ok ? nonce.nonce : null)
 *   if (google.ok) await auth.signInWithGoogle(google.idToken, nonce.ok ? { nonce: nonce.nonce } : {})
 * `module`
 * is the app's native module, or null where the installed app lacks it (iOS, older builds):
 * GOOGLE_UNAVAILABLE then, as without `webClientId` (the website's OAuth client, whose tokens Better
 * Auth accepts). CANCELLED means the person closed the sheet: nothing to say.
 */
export async function googleIdToken(
  module: GoogleCredentialModule | null | undefined,
  webClientId: string | null | undefined,
  nonce?: string | null,
): Promise<GoogleTokenResult> {
  if (!module || !webClientId) return { ok: false, code: 'GOOGLE_UNAVAILABLE' }
  try {
    // The nonce goes into Google's request (Credential Manager's setNonce), so the token carries it.
    const { idToken } = await (nonce ? module.signIn(webClientId, nonce) : module.signIn(webClientId))
    if (typeof idToken !== 'string' || !idToken) return { ok: false, code: 'GOOGLE_FAILED', detail: 'NO_TOKEN' }
    return { ok: true, idToken }
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    if (code === 'ERR_CANCELLED') return { ok: false, code: 'CANCELLED' }
    if (code === 'ERR_NO_ACCOUNT') return { ok: false, code: 'NO_GOOGLE_ACCOUNT' }
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, code: 'GOOGLE_FAILED', detail: `${code || 'UNKNOWN'}: ${message}` }
  }
}
