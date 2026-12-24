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
import type { AuthContext, BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { deleteSessionCookie } from 'better-auth/cookies'
import { bearer } from 'better-auth/plugins/bearer'
import { Clock, Data, Effect } from 'effect'
import { PASSKEY_CODES, PASSWORD, REAUTH_MINUTES } from './rules'
import { runFor } from './run'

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
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Why a request is refused: the code its answer has, and Better Auth's name for the status. */
class Refused extends Data.TaggedError('Refused')<{
  readonly code: string
  readonly status: 'BAD_REQUEST' | 'UNAUTHORIZED' | 'INTERNAL_SERVER_ERROR'
}> {}
const refuse = (code: string, status: Refused['status'] = 'UNAUTHORIZED') => new Refused({ code, status })
const answerTo = ({ code, status }: Refused) => APIError.from(status, { code, message: code })
const run = runFor(answerTo)

/** In milliseconds; NaN for a missing or broken date, which no comparison below lets through. */
const time = (value: Date | string | null | undefined) => (value ? new Date(value).getTime() : Number.NaN)

const noteKey = Effect.fnUntraced(function* (token: string) {
  const digest = yield* Effect.promise(() => globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  return `passkey-sign-in:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
})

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
const sessionOf = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<Session, Refused> {
  // It answers nothing when there is no valid token.
  const changed: unknown = yield* Effect.promise(async () => bearer().hooks.before[0]?.handler({ ...ctx, returnHeaders: false }))
  const context = isRecord(changed) && isRecord(changed.context) ? changed.context : {}
  const headers = context.headers instanceof Headers ? { headers: context.headers } : {}
  // Read again, whatever an app's own hook has read before.
  return yield* signedIn({ ...ctx, ...headers, context: { ...ctx.context, session: null } })
})

/** The session a request is for, from the database. */
const signedIn = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<Session, Refused> {
  const session = yield* Effect.promise(() => getSessionFromCtx(ctx, { disableCookieCache: true }))
  return session ?? (yield* refuse('UNAUTHORIZED'))
})

/** What a passkey sign-in is worth: 'ok', or the code that says why it can't stand in for the password. */
function worth(passkey: Passkey, user: Session['user'], checked: boolean, now: number): string {
  if (!checked) return PASSKEY_CODES.notChecked
  const added = time(passkey.createdAt)
  const old = now - added >= PASSKEY_TRUST_DAYS * DAY
  const withAccount = added - time(user.createdAt) <= WITH_ACCOUNT_MINUTES * MINUTE
  return old || withAccount ? 'ok' : PASSKEY_CODES.tooNew
}

type NewPassword = { newPassword: string }
type NewPasswordSchema = {
  readonly version: 1
  readonly vendor: string
  readonly types?: { readonly input: NewPassword; readonly output: NewPassword } | undefined
  readonly validate: (value: unknown) => { value: NewPassword } | { issues: { message: string }[] }
}
/** /passkey/new-password's body, as a Standard Schema (Better Auth's endpoints read any), so the kit needs no validator. */
const NEW_PASSWORD_BODY: { readonly '~standard': NewPasswordSchema } = {
  '~standard': {
    version: 1,
    vendor: 'kit',
    validate(value) {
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
  if (verification.registrationInfo?.credential.id !== clientData.id) throw answerTo(refuse('PASSKEY_NOT_READ', 'BAD_REQUEST'))
}

/** What this session's note says. No note, or one that ran out: a passkey sign-in is needed. */
const stateOf = Effect.fnUntraced(function* ({ internalAdapter }: AuthContext, session: Session): Effect.fn.Return<RecentPasskey> {
  const key = yield* noteKey(session.session.token)
  const row = yield* Effect.promise(() => internalAdapter.findVerificationValue(key))
  if (!row || !(time(row.expiresAt) > (yield* Clock.currentTimeMillis))) return { recent: false, code: PASSKEY_CODES.required }
  return row.value === `ok:${session.user.id}` ? { recent: true } : { recent: false, code: row.value }
})

/**
 * Any sign-in from the last minutes, but not with a passkey that was only just added, nor an admin looking at the
 * account (impersonation), which starts a session of its own.
 */
const signedInNow = Effect.fnUntraced(function* ({ session }: Session, state: RecentPasskey) {
  if (state.recent) return true
  if (state.code !== PASSKEY_CODES.required || session.impersonatedBy) return false
  return (yield* Clock.currentTimeMillis) - time(session.createdAt) < REAUTH_MINUTES * MINUTE
})
/** The same, or refused. */
const needsRecentSignIn = Effect.fnUntraced(function* (ctx: HookCtx, session: Session): Effect.fn.Return<void, Refused> {
  if (!(yield* signedInNow(session, yield* stateOf(ctx.context, session)))) return yield* refuse('REAUTH_REQUIRED')
})

const hasPassword = Effect.fnUntraced(function* ({ internalAdapter }: AuthContext, userId: string) {
  const accounts = yield* Effect.promise(() => internalAdapter.findAccounts(userId))
  return accounts.some((account) => account.providerId === 'credential' && Boolean(account.password))
})

/** Ends the account's other sessions. Until none is left: the adapter lists a hundred at a time. */
const endOthers = Effect.fnUntraced(function* ({ internalAdapter, logger }: AuthContext, { session, user }: Session) {
  let ended: string[] = []
  for (;;) {
    const others = (yield* Effect.promise(() => internalAdapter.listSessions(user.id)))
      .map((other) => other.token)
      .filter((token) => token !== session.token)
    if (others.length === 0) return
    if (others.some((token) => ended.includes(token))) {
      // An app's own hook kept them.
      logger.error('new password: some of the other sessions could not be ended')
      return
    }
    yield* Effect.promise(() => internalAdapter.deleteSessions(others))
    ended = others
  }
})

const setPassword = Effect.fnUntraced(function* (ctx: HookCtx, newPassword: string): Effect.fn.Return<void, Refused> {
  const { context } = ctx
  const session = yield* signedIn(ctx)
  if (newPassword.length < PASSWORD.min) return yield* refuse('PASSWORD_TOO_SHORT', 'BAD_REQUEST')
  if (newPassword.length > PASSWORD.max) return yield* refuse('PASSWORD_TOO_LONG', 'BAD_REQUEST')
  const state = yield* stateOf(context, session)
  if (!state.recent) return yield* refuse(state.code)
  // An account made with Google sets a first password instead (/set-password).
  if (!(yield* hasPassword(context, session.user.id))) return yield* refuse('CREDENTIAL_ACCOUNT_NOT_FOUND', 'BAD_REQUEST')
  const hash = yield* Effect.promise(async () => context.password.hash(newPassword))
  // Spent before the change: of two at the same time, one wins.
  const key = yield* noteKey(session.session.token)
  if (!(yield* Effect.promise(() => context.internalAdapter.consumeVerificationValue(key)))) return yield* refuse(PASSKEY_CODES.required)
  yield* Effect.promise(() => context.internalAdapter.updatePassword(session.user.id, hash))
  yield* endOthers(context, session)
})

const mayDeleteAccount = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<void, Refused> {
  // A password that was given is checked by Better Auth itself.
  if (isRecord(ctx.body) && ctx.body.password) return
  const session = yield* sessionOf(ctx)
  const state = yield* stateOf(ctx.context, session)
  if (state.recent) return
  if (yield* hasPassword(ctx.context, session.user.id)) return yield* refuse('INVALID_PASSWORD')
  if (!(yield* signedInNow(session, state))) return yield* refuse('REAUTH_REQUIRED')
})

const mayUnlink = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<void, Refused> {
  const id = isRecord(ctx.body) ? ctx.body.accountId : undefined
  if (typeof id !== 'string') return
  const session = yield* sessionOf(ctx)
  const account = yield* Effect.promise(() =>
    ctx.context.adapter.findOne<{ providerId: string }>({ model: 'account', where: [{ field: 'id', value: id }] }),
  )
  if (account?.providerId === 'credential') return yield* refuse('PASSWORD_CANNOT_BE_REMOVED', 'BAD_REQUEST')
  yield* needsRecentSignIn(ctx, session)
})

/** What the browser sent for a passkey, or nothing. */
const responseIn = (body: unknown) => (isRecord(body) && isRecord(body.response) ? body.response : null)

const isNewPasskey = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<void, Refused> {
  const id = responseIn(ctx.body)?.id
  if (typeof id !== 'string') return
  const there = yield* Effect.promise(() =>
    ctx.context.adapter.findOne({ model: 'passkey', where: [{ field: 'credentialID', value: id }] }),
  )
  if (there) return yield* refuse('PASSKEY_ALREADY_ADDED', 'BAD_REQUEST')
})

/** Notes what a sign-in with a passkey is worth, for the session it made. */
const note = Effect.fnUntraced(function* (context: AuthContext, made: Session, response: Record<string, unknown>, signIn: boolean) {
  const { adapter, internalAdapter, logger } = context
  const { id } = response
  const [passkey, copy] =
    typeof id === 'string'
      ? yield* Effect.promise(() => adapter.findMany<Passkey>({ model: 'passkey', where: [{ field: 'credentialID', value: id }] }))
      : []
  const now = yield* Clock.currentTimeMillis
  const sure = signIn && passkey && !copy && passkey.userId === made.user.id
  const value = sure ? worth(passkey, made.user, personChecked(response), now) : PASSKEY_CODES.tooNew
  const identifier = yield* noteKey(made.session.token)
  const noted: unknown = yield* Effect.promise(() =>
    internalAdapter.createVerificationValue({
      identifier,
      value: value === 'ok' ? `ok:${made.user.id}` : value,
      expiresAt: new Date(now + REAUTH_MINUTES * MINUTE),
    }),
  )
  // An app's own hook can refuse it without an error
  if (!noted) return yield* Effect.die(new Error('the note was not stored'))
  // Better Auth removes an expired row only when it is read again: sweep them here.
  yield* Effect.promise(async () =>
    context.runInBackgroundOrAwait(
      adapter
        .deleteMany({ model: 'verification', where: [{ field: 'expiresAt', operator: 'lt', value: new Date(now) }] })
        .catch((error: unknown) => logger.error('recent passkey: expired rows not swept', error)),
    ),
  )
})

const noteSignIn = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<void, Refused> {
  const { context } = ctx
  const made: Session | null = context.newSession
  const response = responseIn(ctx.body)
  if (!made || !response) return
  yield* note(context, made, response, ctx.path === '/passkey/verify-authentication').pipe(
    Effect.catchDefect((error) =>
      Effect.gen(function* () {
        // A session without its note would count as any other sign-in: none, then. They try again.
        context.logger.error('recent passkey: sign-in not noted', error)
        yield* Effect.promise(() => context.internalAdapter.deleteSessions([made.session.token]))
        // The cookies go too: one of them says who is signed in for some minutes without asking the database.
        deleteSessionCookie(ctx)
        return yield* refuse('PASSKEY_NOT_NOTED', 'INTERNAL_SERVER_ERROR')
      }),
    ),
  )
})

export function recentPasskey() {
  return {
    id: 'recent-passkey',
    endpoints: {
      /** Whether this session may set a new password or delete the account without the old password. */
      recentPasskeySignIn: createAuthEndpoint('/passkey/recent-sign-in', { method: 'GET' }, async (ctx) => {
        ctx.setHeader('cache-control', 'no-store')
        return ctx.json(await run(Effect.flatMap(signedIn(ctx), (session) => stateOf(ctx.context, session))))
      }),

      /** A new password without the old one. The account's other sessions end; this one stays. */
      newPasswordByPasskey: createAuthEndpoint('/passkey/new-password', { method: 'POST', body: NEW_PASSWORD_BODY }, async (ctx) => {
        await run(setPassword(ctx, ctx.body.newPassword))
        return ctx.json({ status: true })
      }),
    },
    hooks: {
      // For requests to /api/auth and for auth.api calls alike.
      before: [
        { matcher: (ctx) => ctx.path === '/delete-user', handler: createAuthMiddleware((ctx) => run(mayDeleteAccount(ctx))) },
        { matcher: (ctx) => ctx.path === '/unlink-account', handler: createAuthMiddleware((ctx) => run(mayUnlink(ctx))) },
        {
          matcher: (ctx) => ctx.path === '/passkey/delete-passkey',
          handler: createAuthMiddleware((ctx) => run(Effect.flatMap(sessionOf(ctx), (session) => needsRecentSignIn(ctx, session)))),
        },
        {
          // With `sameIdentifier`: no second passkey under an identifier that is there, on whatever account.
          matcher: (ctx) => ctx.path === '/passkey/verify-registration',
          handler: createAuthMiddleware((ctx) => run(isNewPasskey(ctx))),
        },
      ],
      after: [
        {
          // Adding a passkey can make a session too (`createSession`): it is worth what a new passkey is.
          matcher: (ctx) => ctx.path === '/passkey/verify-authentication' || ctx.path === '/passkey/verify-registration',
          handler: createAuthMiddleware((ctx) => run(noteSignIn(ctx))),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
