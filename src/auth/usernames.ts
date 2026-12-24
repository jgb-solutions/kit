/**
 * Changing a username, the same in every app (owner, 2026-12-12: "I can't update my username. That
 * should be doable. In all our apps."). Built on Better Auth's username plugin: the live check is its
 * `/is-username-available`, the change is its `/update-user` with `username`. This plugin adds what
 * those endpoints leave to the app:
 *
 * - **Signed in only.** The live check answers only a signed-in person (a page with a session), so
 *   nobody can list usernames from outside; both endpoints have rate limits (RATE_LIMIT_RULES).
 * - **Reserved names** ("admin", "support"… and the app's own), compared by look-alike key, are taken
 *   for everyone: at sign-up, in the check, in the change, and for Google's automatic usernames.
 * - **Held names.** The username someone leaves stays theirs for `holdDays`: nobody else can take it
 *   to pass as them, and they can take it back (an undo, allowed at any time).
 * - **One change per `changeEveryDays`** (taking a held name back doesn't count), so nobody cycles
 *   through names to hold many.
 * - **The display username follows.** It is always the username in the case it was typed, never
 *   another name.
 *
 * Held names live in the `usernameHold` table (this plugin's schema: run the app's migrations).
 */
import type { AuthContext, BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { Cause, Clock, Data, Effect, Exit } from 'effect'
import { isReservedUsername, USERNAME_CHANGE_CODES } from './rules'

const DAY_MS = 24 * 60 * 60 * 1000

export type UsernameChangeOptions = {
  /** How long a username someone leaves stays theirs (30 days). */
  holdDays?: number
  /** At most one change in this many days (30). 0 for no limit. */
  changeEveryDays?: number
  /** The app's own reserved usernames (its name, its brand), on top of the kit's RESERVED_USERNAMES. */
  reserved?: readonly string[]
}

/** A held username: `userId` left it at `changedAt`; nobody else may take it before `until`. */
export type UsernameHold = { id: string; username: string; userId: string; changedAt: Date; until: Date }

const HOLD = 'usernameHold'

type Adapter = AuthContext['adapter']
type HookCtx = Parameters<typeof getSessionFromCtx>[0]

/** Why a request is refused, in this file's own terms. Better Auth's answers are made in one place, {@link answerTo}. */
class Refused extends Data.TaggedError('Refused')<{
  readonly why: 'not-signed-in' | 'taken' | 'display-mismatch' | 'changed-recently' | 'off'
}> {}
const refuse = (why: Refused['why']) => new Refused({ why })

function answerTo({ why }: Refused): APIError {
  switch (why) {
    case 'not-signed-in':
      return APIError.from('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Sign in first' })
    case 'taken':
      return APIError.from('BAD_REQUEST', {
        code: 'USERNAME_IS_ALREADY_TAKEN',
        message: 'Username is already taken. Please try another.',
      })
    case 'display-mismatch':
      return APIError.from('BAD_REQUEST', { code: USERNAME_CHANGE_CODES.displayMismatch, message: 'Invalid display username' })
    case 'changed-recently':
      return APIError.from('BAD_REQUEST', { code: USERNAME_CHANGE_CODES.changedRecently, message: 'Username changed recently' })
    case 'off':
      return APIError.from('BAD_REQUEST', { code: USERNAME_CHANGE_CODES.off, message: 'Usernames cannot be changed' })
  }
}

/** Runs it for Better Auth: a refusal is thrown as its answer, and what broke, such as the database, as it came. */
async function run<A>(effect: Effect.Effect<A, Refused>): Promise<A> {
  const exit = await Effect.runPromiseExit(effect)
  if (Exit.isSuccess(exit)) return exit.value
  const cause = Cause.squash(exit.cause)
  throw cause instanceof Refused ? answerTo(cause) : cause
}

/**
 * The signed-in person behind a request, from the session cookie or the app's Bearer token. Before
 * hooks can't see the bearer plugin's work (each hook gets the original request), so the token is read
 * here the way the bearer plugin reads it: `<token>.<HMAC-SHA256 signature>`, checked with the secret.
 */
const signedInUserId = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<string, Refused> {
  const session = yield* Effect.promise(() => getSessionFromCtx(ctx))
  if (session) return session.user.id
  const { secret, internalAdapter } = ctx.context
  const signed = bearerToken(ctx.request?.headers.get('authorization') ?? ctx.headers?.get('authorization') ?? '')
  const [token, signature] = signed.split('.')
  if (!token || !signature || !(yield* Effect.promise(() => validSignature(secret, token, signature))))
    return yield* refuse('not-signed-in')
  const found = yield* Effect.promise(() => internalAdapter.findSession(token))
  if (!found || new Date(found.session.expiresAt).getTime() <= (yield* Clock.currentTimeMillis)) return yield* refuse('not-signed-in')
  return found.user.id
})

/** The signed token in an `authorization` header, or nothing. */
function bearerToken(header: string): string {
  if (header.slice(0, 7).toLowerCase() !== 'bearer ') return ''
  const signed = header.slice(7).trim()
  if (!signed.includes('%')) return signed
  try {
    return decodeURIComponent(signed)
  } catch {
    return ''
  }
}

async function validSignature(secret: string, value: string, signature: string): Promise<boolean> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = Uint8Array.from(atob(signature.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
  } catch {
    return false
  }
  return crypto.subtle.verify('HMAC', key, bytes, new TextEncoder().encode(value))
}

/** A display username that isn't the username (in another case at most) is refused, at sign-up and on change. */
const checkDisplay = (body: unknown, username: string): Effect.Effect<void, Refused> => {
  const display = displayIn(body)
  return display !== undefined && display.toLowerCase() !== username.toLowerCase() ? Effect.fail(refuse('display-mismatch')) : Effect.void
}

/** Usernames another account holds right now, of these (lower case). */
const held = Effect.fnUntraced(function* (adapter: Adapter, usernames: readonly string[], exceptUserId: string | null) {
  if (usernames.length === 0) return new Set<string>()
  const now = new Date(yield* Clock.currentTimeMillis)
  const rows = yield* Effect.promise(() =>
    adapter.findMany<UsernameHold>({
      model: HOLD,
      where: [
        { field: 'username', operator: 'in', value: [...usernames] },
        { field: 'until', operator: 'gt', value: now },
      ],
    }),
  )
  return new Set(rows.filter((row) => row.userId !== exceptUserId).map((row) => row.username))
})

/** The same for the rest of kit/auth, as a promise. */
export const heldByOthers = (adapter: Adapter, usernames: readonly string[], exceptUserId: string | null) =>
  run(held(adapter, usernames, exceptUserId))

type Me = { id: string; username?: string | null }
const findMe = (adapter: Adapter, id: string) =>
  Effect.promise(() => adapter.findOne<Me>({ model: 'user', where: [{ field: 'id', value: id }] }))

/** When this account may change its username again, or null when it may now. */
const nextChangeAt = Effect.fnUntraced(function* (adapter: Adapter, me: Me, everyDays: number) {
  if (everyDays <= 0) return null
  const holds = yield* Effect.promise(() =>
    adapter.findMany<UsernameHold>({
      model: HOLD,
      where: [{ field: 'userId', value: me.id }],
      sortBy: { field: 'changedAt', direction: 'desc' },
      limit: 2,
    }),
  )
  // A hold on the name they still have is from a change that didn't happen
  const last = holds.find((hold) => hold.username !== me.username)
  if (!last) return null
  const next = new Date(last.changedAt).getTime() + everyDays * DAY_MS
  return next > (yield* Clock.currentTimeMillis) ? new Date(next) : null
})

const textIn = (body: unknown, field: string): string | undefined => {
  const value: unknown = typeof body === 'object' && body !== null ? Reflect.get(body, field) : undefined
  return typeof value === 'string' ? value : undefined
}
const usernameIn = (body: unknown) => textIn(body, 'username')
const displayIn = (body: unknown) => textIn(body, 'displayUsername')

/** What a hook that looks at the body decides: another body, or nothing to change. */
const withBody = (body: unknown, changes: Record<string, string>) => ({
  context: { body: { ...(typeof body === 'object' ? body : {}), ...changes } },
})

/**
 * Username changes with held names (see the top of this file). Without it, `standardAuthOptions`
 * refuses username changes ({@link usernamesFixed}).
 */
export function usernameChanges(options: UsernameChangeOptions = {}) {
  const holdDays = options.holdDays ?? 30
  const everyDays = options.changeEveryDays ?? 30
  const reserved = options.reserved ?? []
  const signUp = Effect.fnUntraced(function* (adapter: Adapter, body: unknown): Effect.fn.Return<void, Refused> {
    const username = usernameIn(body)?.toLowerCase()
    if (!username) return
    yield* checkDisplay(body, username)
    if (isReservedUsername(username, reserved) || (yield* held(adapter, [username], null)).size > 0) return yield* refuse('taken')
  })

  /** False for a name this plugin keeps. Whether an account has it is Better Auth's own question, next. */
  const isFree = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<boolean, Refused> {
    const userId = yield* signedInUserId(ctx)
    const username = usernameIn(ctx.body)?.toLowerCase()
    if (!username) return true
    return !isReservedUsername(username, reserved) && (yield* held(ctx.context.adapter, [username], userId)).size === 0
  })

  const change = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<ReturnType<typeof withBody> | undefined, Refused> {
    const { body } = ctx
    const { adapter } = ctx.context
    const [typed, display] = [usernameIn(body), displayIn(body)]
    if (typed === undefined && display === undefined) return undefined
    const me = yield* findMe(adapter, yield* signedInUserId(ctx))
    if (!me) return yield* refuse('not-signed-in')
    const username = (typed ?? me.username ?? '').trim()
    const lower = username.toLowerCase()
    yield* checkDisplay(body, lower)
    const changes = { ...(typed === undefined ? {} : { username }), displayUsername: display ?? username }
    if (typed === undefined || lower === me.username) return withBody(body, changes)

    if (isReservedUsername(lower, reserved)) return yield* refuse('taken')
    const owner = yield* Effect.promise(() => adapter.findOne<Me>({ model: 'user', where: [{ field: 'username', value: lower }] }))
    if ((owner && owner.id !== me.id) || (yield* held(adapter, [lower], me.id)).size > 0) return yield* refuse('taken')
    const now = new Date(yield* Clock.currentTimeMillis)
    const ownHold = yield* Effect.promise(() =>
      adapter.findOne<UsernameHold>({
        model: HOLD,
        where: [
          { field: 'username', value: lower },
          { field: 'userId', value: me.id },
          { field: 'until', operator: 'gt', value: now },
        ],
      }),
    )
    // Taking one's own held name back is an undo: allowed whenever.
    if (!ownHold && (yield* nextChangeAt(adapter, me, everyDays))) return yield* refuse('changed-recently')
    return withBody(body, changes)
  })

  return {
    id: 'username-changes',
    schema: {
      usernameHold: {
        fields: {
          username: { type: 'string', required: true, unique: true },
          userId: { type: 'string', required: true, references: { model: 'user', field: 'id', onDelete: 'cascade' }, index: true },
          changedAt: { type: 'date', required: true },
          until: { type: 'date', required: true },
        },
      },
    },
    init({ adapter }) {
      /**
       * The name they leave is held before it is free, so nobody can take it in between. A change that then fails leaves a hold on a
       * name they still have: it stops nobody, and `nextChangeAt` doesn't count it.
       */
      const hold = Effect.fnUntraced(function* (userId: string, next: string) {
        const me = yield* findMe(adapter, userId)
        const old = me?.username
        if (!old || old === next) return
        const now = yield* Clock.currentTimeMillis
        yield* Effect.promise(() => adapter.deleteMany({ model: HOLD, where: [{ field: 'username', value: old }] }))
        yield* Effect.promise(() =>
          adapter.create({
            model: HOLD,
            data: { username: old, userId, changedAt: new Date(now), until: new Date(now + holdDays * DAY_MS) },
          }),
        )
      })
      /** Expired holds go, and the name they have now is no longer held. */
      const tidy = Effect.fnUntraced(function* (username: string) {
        const now = new Date(yield* Clock.currentTimeMillis)
        yield* Effect.promise(() => adapter.deleteMany({ model: HOLD, where: [{ field: 'until', operator: 'lte', value: now }] }))
        yield* Effect.promise(() => adapter.deleteMany({ model: HOLD, where: [{ field: 'username', value: username }] }))
      })
      return {
        options: {
          databaseHooks: {
            user: {
              update: {
                async before(user: Record<string, unknown>, context) {
                  const session = context?.context.session
                  if (context?.path !== '/update-user' || typeof user.username !== 'string' || !session) return
                  await run(hold(session.user.id, user.username))
                },
                async after(user: Record<string, unknown>, context) {
                  if (context?.path !== '/update-user' || typeof user.username !== 'string') return
                  await run(tidy(user.username))
                },
              },
            },
          },
        },
      }
    },
    endpoints: {
      /** When the signed-in person may change their username again (`null`: now). */
      usernameChangeStatus: createAuthEndpoint('/username-change-status', { method: 'GET' }, async (ctx) => {
        const session = await getSessionFromCtx(ctx)
        if (!session) throw answerTo(refuse('not-signed-in'))
        const { adapter } = ctx.context
        const next = await run(
          Effect.flatMap(findMe(adapter, session.user.id), (me) => (me ? nextChangeAt(adapter, me, everyDays) : Effect.succeed(null))),
        )
        return ctx.json({ nextChangeAt: next ? next.toISOString() : null })
      }),
    },
    hooks: {
      before: [
        {
          // Sign-up: a reserved or held username is taken.
          matcher: (ctx) => ctx.path === '/sign-up/email',
          handler: createAuthMiddleware((ctx) => run(signUp(ctx.context.adapter, ctx.body))),
        },
        {
          // The live check: signed in only; reserved names and names someone else holds aren't free.
          matcher: (ctx) => ctx.path === '/is-username-available',
          handler: createAuthMiddleware(async (ctx) => ((await run(isFree(ctx))) ? undefined : ctx.json({ available: false }))),
        },
        {
          // The change: the rules above, at most one change per `changeEveryDays`, and the display username follows.
          matcher: (ctx) => ctx.path === '/update-user',
          handler: createAuthMiddleware((ctx) => run(change(ctx))),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

/**
 * Without `usernameChanges`: usernames are fixed after sign-up (the live check still works, so
 * sign-up forms can use it), and reserved names are refused at sign-up.
 */
export function usernamesFixed(options: { reserved?: readonly string[] } = {}) {
  const reserved = options.reserved ?? []
  return {
    id: 'usernames-fixed',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/sign-up/email' || ctx.path === '/is-username-available',
          handler: createAuthMiddleware(async (ctx) => {
            const username = usernameIn(ctx.body)?.toLowerCase()
            if (!username) return
            if (ctx.path === '/sign-up/email') await run(checkDisplay(ctx.body, username))
            if (!isReservedUsername(username, reserved)) return
            if (ctx.path === '/is-username-available') return ctx.json({ available: false })
            throw answerTo(refuse('taken'))
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/update-user',
          handler: createAuthMiddleware(async (ctx) => {
            if (usernameIn(ctx.body) !== undefined || displayIn(ctx.body) !== undefined) throw answerTo(refuse('off'))
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
