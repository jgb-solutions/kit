/**
 * Sign-in pieces that run in the website's browser, the same in every app: passkeys against Better
 * Auth's own endpoints, the action a visitor tried before signing in, and the signed-in flag. No
 * dependencies: the app passes `@simplewebauthn/browser` in (loaded only when a passkey button is
 * pressed), so no auth library ships to every visitor.
 *
 *   import { passkeyClient } from '@jgb-solutions/kit/auth/browser'
 *   const passkeys = passkeyClient({ webauthn: () => import('@simplewebauthn/browser') })
 *   const result = await passkeys.signIn() // { ok: true } or { ok: false, code }
 */

/** What a passkey call answers: done, or a code (Better Auth's, or CANCELLED / NETWORK / INVALID_OPTIONS). */
export type PasskeyResult = { ok: true } | { ok: false; code: string }

/**
 * The two calls of `@simplewebauthn/browser` this module makes. The options come from Better Auth's
 * passkey endpoints, which build them for these very functions.
 */
export type WebAuthnBrowser = {
  startAuthentication(input: { optionsJSON: never }): Promise<unknown>
  startRegistration(input: { optionsJSON: never }): Promise<unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const codeOf = (body: unknown, fallback: string) => (isRecord(body) && typeof body.code === 'string' && body.code ? body.code : fallback)

/** Better Auth's WebAuthn options: a challenge at least, or they can't be from its endpoint. */
const looksLikeOptions = (body: unknown): boolean => isRecord(body) && typeof body.challenge === 'string'

/**
 * Passkeys in the browser: the WebAuthn ceremony with the app's `@simplewebauthn/browser`, against
 * Better Auth's endpoints under `base` (same origin, so its session and challenge cookies ride along).
 */
export function passkeyClient(config: { webauthn: () => Promise<WebAuthnBrowser>; base?: string; fetch?: typeof globalThis.fetch }) {
  const base = (config.base ?? '/api/auth/passkey').replace(/\/+$/, '')
  const fetcher = config.fetch ?? globalThis.fetch.bind(globalThis)

  async function call(path: string, body?: unknown): Promise<{ ok: boolean; body: unknown } | null> {
    try {
      const response = await fetcher(`${base}/${path}`, {
        credentials: 'same-origin',
        ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      })
      return { ok: response.ok, body: await response.json().catch(() => null) }
    } catch {
      return null
    }
  }

  async function ceremony(
    optionsPath: string,
    run: (webauthn: WebAuthnBrowser, optionsJSON: never) => Promise<unknown>,
    verifyPath: string,
    extra: Record<string, unknown>,
  ): Promise<PasskeyResult> {
    const options = await call(optionsPath)
    if (!options) return { ok: false, code: 'NETWORK' }
    if (!options.ok) return { ok: false, code: codeOf(options.body, 'FAILED') }
    if (!looksLikeOptions(options.body)) return { ok: false, code: 'INVALID_OPTIONS' }
    let webauthn: WebAuthnBrowser
    try {
      webauthn = await config.webauthn()
    } catch {
      // Its code couldn't be loaded (no connection, or gone after a deploy): nobody cancelled anything.
      return { ok: false, code: 'NETWORK' }
    }
    let response: unknown
    try {
      // Checked above as Better Auth's options, which it builds for @simplewebauthn/browser.
      response = await run(webauthn, options.body as never)
    } catch {
      return { ok: false, code: 'CANCELLED' }
    }
    const verified = await call(verifyPath, { response, ...extra })
    if (!verified) return { ok: false, code: 'NETWORK' }
    return verified.ok ? { ok: true } : { ok: false, code: codeOf(verified.body, 'FAILED') }
  }

  return {
    /** Signs in with a passkey on this device. On success the session cookie is set: reload or refetch. */
    signIn: () =>
      ceremony(
        'generate-authenticate-options',
        (webauthn, optionsJSON) => webauthn.startAuthentication({ optionsJSON }),
        'verify-authentication',
        {},
      ),

    /** Adds a passkey, named `name`, to the signed-in account. */
    add: (name: string) =>
      ceremony(
        `generate-register-options?name=${encodeURIComponent(name)}`,
        (webauthn, optionsJSON) => webauthn.startRegistration({ optionsJSON }),
        'verify-registration',
        { name },
      ),
  }
}

/** Something a signed-out visitor tapped (a heart, Follow), to do once they're signed in. */
export type PendingAction<Kind extends string> = { kind: Kind; name?: string; run: () => Promise<unknown> }

/**
 * The action a visitor tried before signing in, kept in this tab's memory only: no storage, nothing in
 * the URL. The button sets it and opens sign-in; sign-in finishes it once the person is in. A full
 * reload on the way (a Google round trip) drops it: the visitor is signed in all the same and can tap again.
 */
export function createPendingAction<Kind extends string>() {
  let pending: PendingAction<Kind> | undefined
  return {
    set(action: PendingAction<Kind>): void {
      pending = action
    },
    /** The name of what the visitor tapped, for the sign-in notice. */
    name(): string | undefined {
      return pending?.name
    },
    clear(): void {
      pending = undefined
    },
    /**
     * Runs the pending action once signed in and answers its kind, for the confirmation. With nothing
     * pending it answers `otherwise` (for example 'signed-in' for a visitor sent from a page that needs
     * an account). A failed action answers undefined: they're signed in and can tap again.
     */
    async finish<Otherwise extends string | undefined = undefined>(otherwise?: Otherwise): Promise<Kind | Otherwise | undefined> {
      const action = pending
      pending = undefined
      if (!action) return otherwise
      try {
        await action.run()
        return action.kind
      } catch {
        return undefined
      }
    },
  }
}

/**
 * Where to go after signing in: `next`, with `#done=<kind>` when something was done. `next` must
 * already be a path checked with `safeRedirect` (kit/auth/rules): this adds the flash, it checks nothing.
 */
export function afterSignIn(next: string, done: string | undefined): string {
  return done ? `${next.split('#')[0]}#done=${encodeURIComponent(done)}` : next
}

/**
 * True when the signed-in flag cookie (`signedInFlag` in `standardAuthOptions`, readable by scripts,
 * unlike the session) says this browser is signed in: a cached page can then fetch the person's own
 * bits without a request for every visitor. A hint only; the server always checks the session.
 */
export function readSignedInFlag(name: string, cookie: string = typeof document === 'undefined' ? '' : document.cookie): boolean {
  return cookie.split(';').some((part) => {
    const [key, value] = part.split('=')
    return key?.trim() === name && value?.trim() === '1'
  })
}
