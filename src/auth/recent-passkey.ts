/**
 * A forgotten password, when a passkey still opens the account: for 5 minutes after signing in with it, that
 * session may set a new password or delete the account without the old password.
 *
 * The rules:
 *
 * - **Only a passkey sign-in counts**, noted at the moment it is checked and for that session only.
 * - **The device checked the person** (fingerprint, face or PIN).
 * - **The passkey is at least 7 days old**, or as old as the account: its owner has had time to see it on the account
 *   page and remove it.
 * - **5 minutes, one password.** The note is spent by the change, and every other session ends.
 * - **Deleting an account always asks again**: the password, or the note.
 * - **Removing a passkey**, or disconnecting an account, takes a sign-in from the last 5 minutes.
 * - **One passkey, one row.**
 *
 * Passkeys and a Google account that were added before stay, so the account page asks to check them after a new password.
 *
 * Kept in Better Auth's verification table, under a hash of the session's token: no new table.
 */
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { bearer } from 'better-auth/plugins/bearer'
import { PASSKEY_CODES, PASSWORD, REAUTH_MINUTES } from './rules'

/** How old a passkey must be before it can stand in for the password. */
export const PASSKEY_TRUST_DAYS = 7
/** A passkey added this soon after the account was made counts at once. */
const WITH_ACCOUNT_MINUTES = 60
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** Whether the session may do it, or the code that says why not. */
export type RecentPasskey = { recent: true } | { recent: false; code: string }

type Passkey = { userId: string; createdAt?: Date | string | null | undefined }
type Session = {
  session: { token: string; createdAt: Date | string; impersonatedBy?: string | null }
  user: { id: string; createdAt: Date | string }
}
type Verification = { value: string; expiresAt: Date | string }
/** The parts of Better Auth's context this plugin uses. */
type Context = {
  newSession: Session | null
  logger: { error(message: string, ...rest: unknown[]): void }
  runInBackgroundOrAwait(work: Promise<unknown>): unknown
  password: { hash(password: string): Promise<string> }
  internalAdapter: {
    findAccounts(userId: string): Promise<{ providerId: string; password?: string | null | undefined }[]>
    updatePassword(userId: string, hash: string): Promise<unknown>
    listSessions(userId: string): Promise<{ token: string }[]>
    deleteSessions(tokens: string[]): Promise<unknown>
    createVerificationValue(data: { identifier: string; value: string; expiresAt: Date }): Promise<unknown>
    findVerificationValue(identifier: string): Promise<Verification | null>
    consumeVerificationValue(identifier: string): Promise<Verification | null>
  }
  adapter: {
    findOne<T>(input: { model: string; where: { field: string; value: unknown }[] }): Promise<T | null>
    findMany<T>(input: { model: string; where: { field: string; value: unknown }[] }): Promise<T[]>
    deleteMany(input: { model: string; where: { field: string; operator: 'lt'; value: unknown }[] }): Promise<unknown>
  }
}
const contextOf = (ctx: { context: unknown }) => ctx.context as Context

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const refuse = (code: string, status: 'BAD_REQUEST' | 'UNAUTHORIZED' | 'INTERNAL_SERVER_ERROR' = 'UNAUTHORIZED') =>
  APIError.from(status, { code, message: code })
/** In milliseconds; NaN for a missing or broken date, which no comparison below lets through. */
const time = (value: Date | string | null | undefined) => (value ? new Date(value).getTime() : Number.NaN)

async function noteKey(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return `passkey-sign-in:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** Whether the device checked the person: the "user verified" flag, in the data the passkey signed. */
function personChecked(response: Record<string, unknown>): boolean {
  const data = isRecord(response.response) ? response.response.authenticatorData : undefined
  // Only the plain alphabet, as the signature check reads it.
  if (typeof data !== 'string' || !/^[\w-]+=*$/.test(data)) return false
  try {
    const flags = atob(data.replaceAll('-', '+').replaceAll('_', '/')).charCodeAt(32)
    return (flags & 0x04) !== 0
  } catch {
    return false
  }
}

type HookCtx = Parameters<typeof getSessionFromCtx>[0]

/**
 * The session the endpoint will act for. A before hook gets the request as it came: the bearer plugin's change
 * (the app's token) reaches the endpoint only, so the same change is made here.
 */
async function sessionOf(ctx: HookCtx): Promise<Session | null> {
  // It answers nothing when there is no valid token.
  const changed: unknown = await bearer().hooks.before[0]?.handler({ ...ctx, returnHeaders: false })
  const context = isRecord(changed) && isRecord(changed.context) ? changed.context : {}
  const headers = context.headers instanceof Headers ? { headers: context.headers } : {}
  // Read again, whatever an app's own hook has read before.
  return getSessionFromCtx({ ...ctx, ...headers, context: { ...ctx.context, session: null } }, { disableCookieCache: true })
}

/** What a passkey sign-in is worth: 'ok', or the code that says why it can't stand in for the password. */
function worth(passkey: Passkey, user: Session['user'], checked: boolean): string {
  if (!checked) return PASSKEY_CODES.notChecked
  const added = time(passkey.createdAt)
  const old = Date.now() - added >= PASSKEY_TRUST_DAYS * DAY
  const withAccount = added - time(user.createdAt) <= WITH_ACCOUNT_MINUTES * MINUTE
  return old || withAccount ? 'ok' : PASSKEY_CODES.tooNew
}

/** /passkey/new-password's body, as a Standard Schema (Better Auth's endpoints read any), so the kit needs no validator. */
const NEW_PASSWORD_BODY = {
  '~standard': {
    version: 1 as const,
    vendor: 'kit',
    types: undefined as { input: { newPassword: string }; output: { newPassword: string } } | undefined,
    validate(value: unknown): { value: { newPassword: string } } | { issues: { message: string }[] } {
      const newPassword = isRecord(value) ? value.newPassword : undefined
      return typeof newPassword === 'string' ? { value: { newPassword } } : { issues: [{ message: 'Invalid password' }] }
    },
  },
}

/**
 * For the passkey plugin's `registration.afterVerification`: the identifier in the signed answer, which is what gets
 * stored, must be the one the request names beside it, which is what the hook below looked for. No query here: it
 * runs inside the transaction that stores the passkey.
 */
export function sameIdentifier({
  verification,
  clientData,
}: {
  verification: { registrationInfo?: { credential: { id: string } } | undefined }
  clientData: { id: string }
}): void {
  if (verification.registrationInfo?.credential.id !== clientData.id) throw refuse('PASSKEY_NOT_READ', 'BAD_REQUEST')
}

export function recentPasskey() {
  /** What this session's note says. No note, or one that ran out: a passkey sign-in is needed. */
  async function stateOf(context: Context, session: Session): Promise<RecentPasskey> {
    const row = await context.internalAdapter.findVerificationValue(await noteKey(session.session.token))
    if (!row || !(time(row.expiresAt) > Date.now())) return { recent: false, code: PASSKEY_CODES.required }
    return row.value === `ok:${session.user.id}` ? { recent: true } : { recent: false, code: row.value }
  }

  /**
   * Any sign-in from the last minutes, but not with a passkey that was only just added, nor an admin looking at the
   * account (impersonation), which starts a session of its own.
   */
  const signedInNow = ({ session }: Session, state: RecentPasskey) =>
    state.recent ||
    (state.code === PASSKEY_CODES.required && !session.impersonatedBy && Date.now() - time(session.createdAt) < REAUTH_MINUTES * MINUTE)

  const hasPassword = async (context: Context, userId: string) =>
    (await context.internalAdapter.findAccounts(userId)).some((account) => account.providerId === 'credential' && account.password)

  return {
    id: 'recent-passkey',
    endpoints: {
      /** Whether this session may set a new password or delete the account without the old password. */
      recentPasskeySignIn: createAuthEndpoint('/passkey/recent-sign-in', { method: 'GET' }, async (ctx) => {
        ctx.setHeader('cache-control', 'no-store')
        const session = await getSessionFromCtx(ctx, { disableCookieCache: true })
        if (!session) throw refuse('UNAUTHORIZED')
        return ctx.json(await stateOf(contextOf(ctx), session))
      }),

      /** A new password without the old one. The account's other sessions end; this one stays. */
      newPasswordByPasskey: createAuthEndpoint('/passkey/new-password', { method: 'POST', body: NEW_PASSWORD_BODY }, async (ctx) => {
        const context = contextOf(ctx)
        const session = await getSessionFromCtx(ctx, { disableCookieCache: true })
        if (!session) throw refuse('UNAUTHORIZED')
        const { newPassword } = ctx.body
        if (newPassword.length < PASSWORD.min) throw refuse('PASSWORD_TOO_SHORT', 'BAD_REQUEST')
        if (newPassword.length > PASSWORD.max) throw refuse('PASSWORD_TOO_LONG', 'BAD_REQUEST')
        const state = await stateOf(context, session)
        if (!state.recent) throw refuse(state.code)
        // An account made with Google sets a first password instead (/set-password).
        if (!(await hasPassword(context, session.user.id))) throw refuse('CREDENTIAL_ACCOUNT_NOT_FOUND', 'BAD_REQUEST')
        const hash = await context.password.hash(newPassword)
        // Spent before the change: of two at the same time, one wins.
        if (!(await context.internalAdapter.consumeVerificationValue(await noteKey(session.session.token))))
          throw refuse(PASSKEY_CODES.required)
        await context.internalAdapter.updatePassword(session.user.id, hash)
        // Until none is left: the adapter lists a hundred at a time.
        let ended: string[] = []
        for (;;) {
          const others = (await context.internalAdapter.listSessions(session.user.id))
            .map((other) => other.token)
            .filter((token) => token !== session.session.token)
          if (others.length === 0) break
          if (others.some((token) => ended.includes(token))) {
            // An app's own hook kept them.
            context.logger.error('new password: some of the other sessions could not be ended')
            break
          }
          await context.internalAdapter.deleteSessions(others)
          ended = others
        }
        return ctx.json({ status: true })
      }),
    },
    hooks: {
      before: [
        {
          // For requests to /api/auth and for auth.api calls alike.
          matcher: (ctx) => ctx.path === '/delete-user',
          handler: createAuthMiddleware(async (ctx) => {
            // A password that was given is checked by Better Auth itself.
            if (isRecord(ctx.body) && ctx.body.password) return
            const session = await sessionOf(ctx)
            if (!session) throw refuse('UNAUTHORIZED')
            const context = contextOf(ctx)
            const state = await stateOf(context, session)
            if (state.recent) return
            if (await hasPassword(context, session.user.id)) throw refuse('INVALID_PASSWORD')
            if (!signedInNow(session, state)) throw refuse('REAUTH_REQUIRED')
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/unlink-account',
          handler: createAuthMiddleware(async (ctx) => {
            const id = isRecord(ctx.body) ? ctx.body.accountId : undefined
            if (typeof id !== 'string') return
            const session = await sessionOf(ctx)
            if (!session) throw refuse('UNAUTHORIZED')
            const account = await contextOf(ctx).adapter.findOne<{ providerId: string }>({
              model: 'account',
              where: [{ field: 'id', value: id }],
            })
            if (account?.providerId === 'credential') throw refuse('PASSWORD_CANNOT_BE_REMOVED', 'BAD_REQUEST')
            if (!signedInNow(session, await stateOf(contextOf(ctx), session))) throw refuse('REAUTH_REQUIRED')
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/passkey/delete-passkey',
          handler: createAuthMiddleware(async (ctx) => {
            const session = await sessionOf(ctx)
            if (!session) throw refuse('UNAUTHORIZED')
            if (!signedInNow(session, await stateOf(contextOf(ctx), session))) throw refuse('REAUTH_REQUIRED')
          }),
        },
        {
          // With `sameIdentifier`: no second passkey under an identifier that is there, on whatever account.
          matcher: (ctx) => ctx.path === '/passkey/verify-registration',
          handler: createAuthMiddleware(async (ctx) => {
            const id = isRecord(ctx.body) && isRecord(ctx.body.response) ? ctx.body.response.id : undefined
            if (typeof id !== 'string') return
            const there = await contextOf(ctx).adapter.findOne({ model: 'passkey', where: [{ field: 'credentialID', value: id }] })
            if (there) throw refuse('PASSKEY_ALREADY_ADDED', 'BAD_REQUEST')
          }),
        },
      ],
      after: [
        {
          // Adding a passkey can make a session too (`createSession`): it is worth what a new passkey is.
          matcher: (ctx) => ctx.path === '/passkey/verify-authentication' || ctx.path === '/passkey/verify-registration',
          handler: createAuthMiddleware(async (ctx) => {
            const context = contextOf(ctx)
            const made = context.newSession
            const response = isRecord(ctx.body) && isRecord(ctx.body.response) ? ctx.body.response : null
            if (!made || !response) return
            try {
              const [passkey, copy] = await context.adapter.findMany<Passkey>({
                model: 'passkey',
                where: [{ field: 'credentialID', value: response.id }],
              })
              const signIn = ctx.path === '/passkey/verify-authentication'
              const sure = signIn && passkey && !copy && passkey.userId === made.user.id
              const value = sure ? worth(passkey, made.user, personChecked(response)) : PASSKEY_CODES.tooNew
              await context.internalAdapter.createVerificationValue({
                identifier: await noteKey(made.session.token),
                value: value === 'ok' ? `ok:${made.user.id}` : value,
                expiresAt: new Date(Date.now() + REAUTH_MINUTES * MINUTE),
              })
              // Better Auth removes an expired row only when it is read again: sweep them here.
              await context.runInBackgroundOrAwait(
                context.adapter
                  .deleteMany({ model: 'verification', where: [{ field: 'expiresAt', operator: 'lt', value: new Date() }] })
                  .catch((error: unknown) => context.logger.error('recent passkey: expired rows not swept', error)),
              )
            } catch (error) {
              // A session without its note would count as any other sign-in: none, then. They try again.
              context.logger.error('recent passkey: sign-in not noted', error)
              await context.internalAdapter.deleteSessions([made.session.token])
              throw refuse('PASSKEY_NOT_NOTED', 'INTERNAL_SERVER_ERROR')
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
