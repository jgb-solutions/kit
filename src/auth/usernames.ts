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
 *   to pass as them, and they can take it back (an undo, allowed at any time). It is held before the new
 *   one is saved, so a server that stops halfway leaves no name free: at most a hold on the name they
 *   still have, which counts as no change and never stops themselves.
 * - **One change per `changeEveryDays`** (taking a held name back doesn't count), so nobody cycles
 *   through names to hold many.
 * - **The display username follows.** It is always the username in the case it was typed, never
 *   another name.
 *
 * Held names live in the `usernameHold` table (this plugin's schema: run the app's migrations).
 */
import type { AuthContext, BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { Clock, Data, Effect } from 'effect'
import { heldByOthers, HOLD, type UsernameHold } from './held-names'
import { isReservedUsername, USERNAME_CHANGE_CODES } from './rules'
import { runFor } from './run'

const DAY_MS = 24 * 60 * 60 * 1000

export type UsernameChangeOptions = {
  /** How long a username someone leaves stays theirs (30 days). */
  holdDays?: number
  /** At most one change in this many days (30). 0 for no limit. */
  changeEveryDays?: number
  /** The app's own reserved usernames (its name, its brand), on top of the kit's RESERVED_USERNAMES. */
  reserved?: readonly string[]
}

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

const run = runFor(answerTo)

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

type Me = { id: string; username?: string | null }
const findMe = (adapter: Adapter, id: string) =>
  Effect.promise(() => adapter.findOne<Me>({ model: 'user', where: [{ field: 'id', value: id }] }))
const findOwner = (adapter: Adapter, username: string) =>
  Effect.promise(() => adapter.findOne<Me>({ model: 'user', where: [{ field: 'username', value: username }] }))

/**
 * How a claim looks: a hold for the time one change takes. Its `changedAt` is no real time, so it never counts as a change, and one
 * that is left behind by a change that failed is over in a minute.
 */
// A day into 1970: MySQL's timestamps start a second after its beginning
const CLAIMED_AT = new Date(DAY_MS)
const CLAIM_MS = 60_000
/** A claim that ends later than this is a hold. Twice a claim, as two servers' clocks differ. */
const UNDER_WAY_MS = 2 * CLAIM_MS
/** The names one account can want at once. */
const CLAIMS = 2
const isClaim = (hold: UsernameHold) => new Date(hold.changedAt).getTime() === CLAIMED_AT.getTime()
/** A claim of a change that may still be under way. A longer one is the hold on the name they leave, from a change that stopped halfway. */
const isUnderWay = (hold: UsernameHold, now: number) => isClaim(hold) && new Date(hold.until).getTime() <= now + UNDER_WAY_MS

const findHold = (adapter: Adapter, username: string) =>
  Effect.promise(() => adapter.findOne<UsernameHold>({ model: HOLD, where: [{ field: 'username', value: username }] }))
/** Somebody's hold that isn't over, or null. */
const findLiveHold = Effect.fnUntraced(function* (adapter: Adapter, username: string) {
  const found = yield* findHold(adapter, username)
  return found && new Date(found.until).getTime() > (yield* Clock.currentTimeMillis) ? found : null
})

/** What a change under way leaves. */
type Left = { userId: string; old: string }

/** Until when a change's day counts for nobody any more: holds from before it can go, once they are over. */
const countedFrom = (now: number, everyDays: number) =>
  new Date(Math.max(CLAIMED_AT.getTime(), now - (everyDays > 0 ? everyDays * DAY_MS : 0)))

/**
 * Makes the hold on a name this account's for a minute ('mine'), or answers the one of somebody else that stands in the way. A name has
 * one row at most (it is unique in the table), so of two people who want a name at the same moment the database lets one through.
 *
 * A hold that is over but still counts for its owner's next change is 'borrowed': it goes on for that minute and stays its owner's.
 * Whoever comes second is refused, also the same person with a double click.
 */
const claim = Effect.fnUntraced(function* (
  adapter: Adapter,
  username: string,
  userId: string,
  everyDays: number,
): Effect.fn.Return<'mine' | 'borrowed' | UsernameHold> {
  const now = yield* Clock.currentTimeMillis
  const until = new Date(now + CLAIM_MS)
  const found = yield* findHold(adapter, username)
  if (found && new Date(found.until).getTime() > now) return found.userId === userId ? 'mine' : found
  if (found) {
    const over = [
      { field: 'username', value: username },
      { field: 'until', operator: 'lte' as const, value: new Date(now) },
    ]
    const counted = countedFrom(now, everyDays)
    yield* Effect.promise(() =>
      adapter.deleteMany({ model: HOLD, where: [...over, { field: 'changedAt', operator: 'lte', value: counted }] }),
    )
    if ((yield* Effect.promise(() => adapter.updateMany({ model: HOLD, where: over, update: { until } }))) > 0) return 'borrowed'
  }
  const data = { username, userId, changedAt: CLAIMED_AT, until }
  for (let tries = 3; ; tries--) {
    const failed = yield* Effect.promise(() =>
      adapter.create({ model: HOLD, data }).then(
        () => null,
        (error: unknown) => ({ error }),
      ),
    )
    if (!failed) return 'mine'
    const first = yield* findHold(adapter, username)
    if (first) return first.userId === userId ? 'mine' : first
    // Somebody was first and is done by now, so the name can be claimed again; or the database is broken
    if (tries === 1) return yield* Effect.die(failed.error)
  }
})

type Where = NonNullable<Parameters<Adapter['updateMany']>[0]['where']>

/**
 * Holds a name for this account: `mine` is what changes in a row it has already, `hold` a row made or taken over. `over` finds somebody's
 * row that may be replaced: it becomes this account's in one write, so the name is never without a row in between. False when somebody
 * else's other row is there: it stays.
 *
 * Another change of the same person, sent at the same moment, can take the row away or put one there between two of these questions.
 * A new row can't be saved then, as a name has one at most, and all is asked again.
 */
const holdFor = Effect.fnUntraced(function* (
  adapter: Adapter,
  { username, userId, ...hold }: Omit<UsernameHold, 'id'>,
  mine: Partial<typeof hold>,
  over: Where,
): Effect.fn.Return<boolean> {
  const update = (where: Where, changes: Partial<UsernameHold>) =>
    Effect.promise(() => adapter.updateMany({ model: HOLD, where: [{ field: 'username', value: username }, ...where], update: changes }))
  for (let tries = 3; ; tries--) {
    if ((yield* update([{ field: 'userId', value: userId }], mine)) > 0) return true
    if ((yield* update(over, { userId, ...hold })) > 0) return true
    const theirs = yield* findLiveHold(adapter, username)
    if (theirs && theirs.userId !== userId) return false
    const failed = yield* Effect.promise(() =>
      adapter.create({ model: HOLD, data: { username, userId, ...hold } }).then(
        () => null,
        (error: unknown) => ({ error }),
      ),
    )
    if (!failed) return true
    // The name got a row in between: asked again. Or the database is broken, and then that is the answer
    if (tries === 1) return yield* Effect.die(failed.error)
  }
})

/** When this account may change its username again, or null when it may now. */
const nextChangeAt = Effect.fnUntraced(function* (adapter: Adapter, userId: string, everyDays: number) {
  if (everyDays <= 0) return null
  const [last] = yield* Effect.promise(() =>
    adapter.findMany<UsernameHold>({
      model: HOLD,
      where: [
        { field: 'userId', value: userId },
        { field: 'changedAt', operator: 'gt', value: CLAIMED_AT },
      ],
      sortBy: { field: 'changedAt', direction: 'desc' },
      limit: 1,
    }),
  )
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
  // A hundred years at most: dates end somewhere
  const everyDays = Math.min(options.changeEveryDays ?? 30, 36_500)
  const reserved = options.reserved ?? []
  const signUp = Effect.fnUntraced(function* (adapter: Adapter, body: unknown): Effect.fn.Return<void, Refused> {
    const username = usernameIn(body)?.toLowerCase()
    if (!username) return
    yield* checkDisplay(body, username)
    if (isReservedUsername(username, reserved) || (yield* heldByOthers(adapter, [username], null)).size > 0) return yield* refuse('taken')
  })

  /** False for a name this plugin keeps. Whether an account has it is Better Auth's own question, next. */
  const isFree = Effect.fnUntraced(function* (ctx: HookCtx): Effect.fn.Return<boolean, Refused> {
    const userId = yield* signedInUserId(ctx)
    const username = usernameIn(ctx.body)?.toLowerCase()
    if (!username) return true
    return !isReservedUsername(username, reserved) && (yield* heldByOthers(ctx.context.adapter, [username], userId)).size === 0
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
    const owner = yield* findOwner(adapter, lower)
    if ((owner && owner.id !== me.id) || (yield* heldByOthers(adapter, [lower], me.id)).size > 0) return yield* refuse('taken')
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
    if ((!ownHold || isClaim(ownHold)) && (yield* nextChangeAt(adapter, me.id, everyDays))) return yield* refuse('changed-recently')
    return withBody(body, changes)
  })

  /** The changes under way, each with its own request. */
  const leaving = new WeakMap<object, Left>()
  /** The change was refused after all: they keep the name, and its hold is over in a minute, as another change may be under way. */
  const undo = Effect.fnUntraced(function* (adapter: Adapter, { userId, old }: Left) {
    const until = new Date((yield* Clock.currentTimeMillis) + CLAIM_MS)
    yield* Effect.promise(() =>
      adapter.updateMany({
        model: HOLD,
        where: [
          { field: 'username', value: old },
          { field: 'userId', value: userId },
          { field: 'changedAt', operator: 'lte', value: CLAIMED_AT },
        ],
        update: { until },
      }),
    )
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
       * Just before the change: the new name is claimed, so nobody can take it while it goes on, and the one they leave is held for
       * `holdDays`. Gives the name they leave, or null when it stays the same.
       */
      const start = Effect.fnUntraced(function* (userId: string, next: string): Effect.fn.Return<Left | null, Refused> {
        const me = yield* findMe(adapter, userId)
        const old = me?.username
        if (!old || old === next) return null
        /** The claim made here goes, and a real hold stays. */
        const giveUp = (why: Refused['why']) =>
          Effect.promise(() =>
            adapter.deleteMany({
              model: HOLD,
              where: [
                { field: 'username', value: next },
                { field: 'userId', value: userId },
                { field: 'changedAt', operator: 'lte', value: CLAIMED_AT },
              ],
            }),
          ).pipe(Effect.andThen(Effect.fail(refuse(why))))
        if (typeof (yield* claim(adapter, next, userId, everyDays)) !== 'string') return yield* refuse('taken')
        // Asked again, now that nobody else can start on it
        const owner = yield* findOwner(adapter, next)
        if (owner && owner.id !== userId) return yield* giveUp('taken')
        // Somebody else's claim: they were first. Their real hold on a name we have, such as an admin gave us: it stays theirs.
        const leaving = yield* claim(adapter, old, userId, everyDays)
        const now = yield* Clock.currentTimeMillis
        if (typeof leaving !== 'string' && isUnderWay(leaving, now)) return yield* giveUp('taken')
        // Changes that fail, on purpose or not, don't keep name after name from everybody. Counted once ours is in, so it holds for
        // requests sent at the same moment too.
        const claims = yield* Effect.promise(() =>
          adapter.findMany<UsernameHold>({
            model: HOLD,
            where: [
              { field: 'userId', value: userId },
              { field: 'changedAt', operator: 'lte', value: CLAIMED_AT },
              { field: 'until', operator: 'gt', value: new Date(now) },
              { field: 'until', operator: 'lte', value: new Date(now + UNDER_WAY_MS) },
            ],
            limit: CLAIMS + 2,
          }),
        )
        // Without the one they leave
        if (claims.filter(({ username }) => username !== old).length > CLAIMS) return yield* giveUp('changed-recently')
        // Held before the new name is saved: the server can stop at any moment, and then nobody else gets the old one. Still a claim, so
        // it counts as no change yet.
        const until = new Date(now + Math.max(CLAIM_MS, holdDays * DAY_MS))
        // Somebody's old hold, which is over and was borrowed, is replaced. A real hold of somebody else stays in its place
        if (typeof leaving === 'string') {
          const borrowed: Where = [
            { field: 'changedAt', operator: 'gt', value: CLAIMED_AT },
            { field: 'until', operator: 'lte', value: new Date(now + UNDER_WAY_MS) },
          ]
          if (!(yield* holdFor(adapter, { username: old, userId, changedAt: CLAIMED_AT, until }, { until }, borrowed)))
            return yield* giveUp('taken')
        }
        return { userId, old }
      })

      /** The change is done: the hold on the one they left counts from now, and the name they have is held no longer. */
      const finish = Effect.fnUntraced(function* ({ userId, old }: Left, username: string) {
        const now = yield* Clock.currentTimeMillis
        const is = (field: string, value: string) => ({ field, value })
        const over = { field: 'until', operator: 'lte' as const, value: new Date(now) }
        const remove = (where: Parameters<Adapter['deleteMany']>[0]['where']) =>
          Effect.promise(() => adapter.deleteMany({ model: HOLD, where }))
        const hold = { changedAt: new Date(now), until: new Date(now + holdDays * DAY_MS) }
        // Unless somebody else really holds it: that stays
        yield* holdFor(adapter, { username: old, userId, ...hold }, hold, [over])
        yield* remove([is('username', username)])
        // Holds that are over go, once they no longer count for the next change either. Claims never do.
        yield* remove([over, { field: 'changedAt', operator: 'lte', value: countedFrom(now, everyDays) }])
      })

      return {
        options: {
          databaseHooks: {
            user: {
              update: {
                async before(user: Record<string, unknown>, context) {
                  const session = context?.context.session
                  if (context?.path !== '/update-user' || typeof user.username !== 'string' || !session) return
                  // An app's own hook that turns the username into another one after this has to check that name itself
                  const left = await run(start(session.user.id, user.username))
                  if (left) leaving.set(context.context, left)
                },
                async after(user: Record<string, unknown>, context) {
                  const left = context && leaving.get(context.context)
                  // An app's own hook can save the same user in between: not our change yet
                  if (!left || typeof user.username !== 'string' || user.username === left.old) return
                  leaving.delete(context.context)
                  await run(finish(left, user.username))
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
        const next = await run(nextChangeAt(adapter, session.user.id, everyDays))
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
      after: [
        {
          // Still under way after the answer: the name wasn't saved.
          matcher: (ctx) => ctx.path === '/update-user',
          handler: createAuthMiddleware(async (ctx) => {
            const left = leaving.get(ctx.context)
            if (left) await run(undo(ctx.context.adapter, left))
          }),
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
