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
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { USERNAME_CHANGE_CODES, isReservedUsername } from './rules'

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

/** Better Auth's adapter, the part this plugin uses. */
type Adapter = {
  findOne<T>(input: { model: string; where: Where[] }): Promise<T | null>
  findMany<T>(input: {
    model: string
    where?: Where[]
    sortBy?: { field: string; direction: 'asc' | 'desc' }
    limit?: number
  }): Promise<T[]>
  create<T extends Record<string, unknown>>(input: { model: string; data: T; forceAllowId?: boolean }): Promise<unknown>
  delete(input: { model: string; where: Where[] }): Promise<void>
  deleteMany(input: { model: string; where: Where[] }): Promise<number>
}
type Where = {
  field: string
  value: string | number | boolean | Date | string[] | null
  operator?: 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'in'
  connector?: 'AND' | 'OR'
}

const HOLD = 'usernameHold'

type HookCtx = Parameters<typeof getSessionFromCtx>[0] & {
  headers?: Headers | undefined
  request?: Request | undefined
  context: {
    secret: string
    internalAdapter: { findSession(token: string): Promise<{ session: { expiresAt: Date | string }; user: { id: string } } | null> }
  }
}

/**
 * The signed-in person behind a request, from the session cookie or the app's Bearer token. Before
 * hooks can't see the bearer plugin's work (each hook gets the original request), so the token is read
 * here the way the bearer plugin reads it: `<token>.<HMAC-SHA256 signature>`, checked with the secret.
 */
async function signedInUserId(ctx: HookCtx): Promise<string | null> {
  const session = await getSessionFromCtx(ctx)
  if (session) return session.user.id
  const header = ctx.request?.headers.get('authorization') ?? ctx.headers?.get('authorization') ?? ''
  if (header.slice(0, 7).toLowerCase() !== 'bearer ') return null
  let signed = header.slice(7).trim()
  if (signed.includes('%')) {
    try {
      signed = decodeURIComponent(signed)
    } catch {
      return null
    }
  }
  const [token, signature] = signed.split('.')
  if (!token || !signature || !(await validSignature(ctx.context.secret, token, signature))) return null
  const found = await ctx.context.internalAdapter.findSession(token)
  return found && new Date(found.session.expiresAt).getTime() > Date.now() ? found.user.id : null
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
function checkDisplay(body: unknown, username: string) {
  const display = displayIn(body)
  if (display !== undefined && display.toLowerCase() !== username.toLowerCase())
    throw APIError.from('BAD_REQUEST', { code: USERNAME_CHANGE_CODES.displayMismatch, message: 'Invalid display username' })
}

const taken = () =>
  APIError.from('BAD_REQUEST', { code: 'USERNAME_IS_ALREADY_TAKEN', message: 'Username is already taken. Please try another.' })

/** Usernames another account holds right now, of these (lower case). */
export async function heldByOthers(adapter: Adapter, usernames: readonly string[], exceptUserId: string | null, now = new Date()) {
  if (usernames.length === 0) return new Set<string>()
  const rows = await adapter.findMany<UsernameHold>({
    model: HOLD,
    where: [
      { field: 'username', operator: 'in', value: [...usernames] },
      { field: 'until', operator: 'gt', value: now },
    ],
  })
  return new Set(rows.filter((row) => row.userId !== exceptUserId).map((row) => row.username))
}

/** When this account may change its username again, or null when it may now. */
async function nextChangeAt(adapter: Adapter, userId: string, everyDays: number, now = Date.now()): Promise<Date | null> {
  if (everyDays <= 0) return null
  const [last] = await adapter.findMany<UsernameHold>({
    model: HOLD,
    where: [{ field: 'userId', value: userId }],
    sortBy: { field: 'changedAt', direction: 'desc' },
    limit: 1,
  })
  if (!last) return null
  const next = new Date(last.changedAt).getTime() + everyDays * DAY_MS
  return next > now ? new Date(next) : null
}

const usernameIn = (body: unknown): string | undefined =>
  typeof body === 'object' && body !== null && 'username' in body && typeof body.username === 'string' ? body.username : undefined
const displayIn = (body: unknown): string | undefined =>
  typeof body === 'object' && body !== null && 'displayUsername' in body && typeof body.displayUsername === 'string'
    ? body.displayUsername
    : undefined

/**
 * Username changes with held names (see the top of this file). Without it, `standardAuthOptions`
 * refuses username changes ({@link usernamesFixed}).
 */
export function usernameChanges(options: UsernameChangeOptions = {}) {
  const holdDays = options.holdDays ?? 30
  const everyDays = options.changeEveryDays ?? 30
  const reserved = options.reserved ?? []
  // The username an account had when its change started: set by the update's before hook, read by its
  // after hook (same request, same process), then removed.
  const leaving = new Map<string, string>()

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
    init(ctx) {
      const adapter = ctx.adapter as unknown as Adapter
      return {
        options: {
          databaseHooks: {
            user: {
              update: {
                async before(user: Record<string, unknown>, context) {
                  const session = context?.context.session
                  if (context?.path !== '/update-user' || typeof user.username !== 'string' || !session) return
                  const me = await adapter.findOne<{ id: string; username: string | null }>({
                    model: 'user',
                    where: [{ field: 'id', value: session.user.id }],
                  })
                  if (me?.username) leaving.set(me.id, me.username)
                },
                async after(user: Record<string, unknown>, context) {
                  if (context?.path !== '/update-user' || typeof user.id !== 'string') return
                  const old = leaving.get(user.id)
                  leaving.delete(user.id)
                  const now = new Date()
                  if (!old || typeof user.username !== 'string' || old === user.username) return
                  // Expired holds go; the name taken back is no longer held; the old one is held for this account.
                  await adapter.deleteMany({ model: HOLD, where: [{ field: 'until', operator: 'lte', value: now }] })
                  await adapter.deleteMany({ model: HOLD, where: [{ field: 'username', value: user.username }] })
                  await adapter.deleteMany({ model: HOLD, where: [{ field: 'username', value: old }] })
                  await adapter.create({
                    model: HOLD,
                    data: { username: old, userId: user.id, changedAt: now, until: new Date(now.getTime() + holdDays * DAY_MS) },
                  })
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
        if (!session) throw APIError.from('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Sign in first' })
        const next = await nextChangeAt(ctx.context.adapter as unknown as Adapter, session.user.id, everyDays)
        return ctx.json({ nextChangeAt: next ? next.toISOString() : null })
      }),
    },
    hooks: {
      before: [
        {
          // Sign-up: a reserved or held username is taken.
          matcher: (ctx) => ctx.path === '/sign-up/email',
          handler: createAuthMiddleware(async (ctx) => {
            const username = usernameIn(ctx.body)?.toLowerCase()
            if (!username) return
            checkDisplay(ctx.body, username)
            const adapter = ctx.context.adapter as unknown as Adapter
            if (isReservedUsername(username, reserved) || (await heldByOthers(adapter, [username], null)).size > 0) throw taken()
          }),
        },
        {
          // The live check: signed in only; reserved names and names someone else holds aren't free.
          matcher: (ctx) => ctx.path === '/is-username-available',
          handler: createAuthMiddleware(async (ctx) => {
            const userId = await signedInUserId(ctx as HookCtx)
            if (!userId) throw APIError.from('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Sign in first' })
            const username = usernameIn(ctx.body)?.toLowerCase()
            if (!username) return
            const adapter = ctx.context.adapter as unknown as Adapter
            if (isReservedUsername(username, reserved)) return ctx.json({ available: false })
            if ((await heldByOthers(adapter, [username], userId)).size > 0) return ctx.json({ available: false })
            return
          }),
        },
        {
          // The change: the rules above, at most one change per `changeEveryDays`, and the display username follows.
          matcher: (ctx) => ctx.path === '/update-user',
          handler: createAuthMiddleware(async (ctx) => {
            const typed = usernameIn(ctx.body)
            const display = displayIn(ctx.body)
            if (typed === undefined && display === undefined) return
            const userId = await signedInUserId(ctx as HookCtx)
            if (!userId) throw APIError.from('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Sign in first' })
            const adapter = ctx.context.adapter as unknown as Adapter
            const me = await adapter.findOne<{ id: string; username: string | null }>({
              model: 'user',
              where: [{ field: 'id', value: userId }],
            })
            if (!me) throw APIError.from('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Sign in first' })
            const username = (typed ?? me.username ?? '').trim()
            const lower = username.toLowerCase()
            checkDisplay(ctx.body, lower)
            if (typed === undefined || lower === me.username) {
              return {
                context: {
                  body: { ...(ctx.body as object), ...(typed !== undefined ? { username } : {}), displayUsername: display ?? username },
                },
              }
            }
            if (isReservedUsername(lower, reserved)) throw taken()
            const owner = await adapter.findOne<{ id: string }>({ model: 'user', where: [{ field: 'username', value: lower }] })
            if ((owner && owner.id !== me.id) || (await heldByOthers(adapter, [lower], me.id)).size > 0) throw taken()
            const ownHold = await adapter.findOne<UsernameHold>({
              model: HOLD,
              where: [
                { field: 'username', value: lower },
                { field: 'userId', value: me.id },
                { field: 'until', operator: 'gt', value: new Date() },
              ],
            })
            // Taking one's own held name back is an undo: allowed whenever.
            if (!ownHold && (await nextChangeAt(adapter, me.id, everyDays)))
              throw APIError.from('BAD_REQUEST', { code: USERNAME_CHANGE_CODES.changedRecently, message: 'Username changed recently' })
            return { context: { body: { ...(ctx.body as object), username, displayUsername: display ?? username } } }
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
            if (ctx.path === '/sign-up/email') checkDisplay(ctx.body, username)
            if (!isReservedUsername(username, reserved)) return
            if (ctx.path === '/is-username-available') return ctx.json({ available: false })
            throw taken()
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/update-user',
          handler: createAuthMiddleware(async (ctx) => {
            if (usernameIn(ctx.body) !== undefined || displayIn(ctx.body) !== undefined)
              throw APIError.from('BAD_REQUEST', { code: USERNAME_CHANGE_CODES.off, message: 'Usernames cannot be changed' })
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
