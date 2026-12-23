/**
 * "An account already uses this address. Is it yours?" (owner, 2026-12-22: "Yes, recommended").
 *
 * Someone signs in with Google, and the address Google confirms is already typed on an account that never
 * confirmed it. It may be theirs, or somebody else's who typed it first. Better Auth refuses to join the two
 * (`account_not_linked`); this plugin turns that refusal into a question, on the website's redirect flow:
 *
 * - Google's answer waits 10 minutes, for this browser only (a signed, HttpOnly cookie). Nothing changes until
 *   they choose, and nothing about the other account is shown.
 * - **Yes** (`/google-address/connect`): with that account's password, or a sign-in to it (a passkey) made after
 *   the question. Google is connected, the address is confirmed, and its other sessions end.
 * - **No** (`/google-address/new`): a new account gets the address. The other one keeps its username, password and
 *   everything in it, and is told once (`/address-notice`). For 30 days the old address and password still open
 *   it, so its owner can find their username.
 *
 * Only an address that was never confirmed is ever moved. Everything is kept in Better Auth's verification
 * table: no new table.
 */
import type { BetterAuthPlugin, BetterAuthRateLimitStorage } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getOAuthState, getSessionFromCtx, isAPIError } from 'better-auth/api'
import { deleteSessionCookie, setSessionCookie } from 'better-auth/cookies'
import { handleOAuthUserInfo } from 'better-auth/oauth2'
import { ADDRESS_CODES, ADDRESS_IN_USE_ERROR, isPlaceholderEmail, PASSWORD, placeholderEmail, safeRedirect } from './rules'

/** How long the question waits for an answer. */
export const ADDRESS_QUESTION_MINUTES = 10
/** How long the old address still opens the account it was taken off. */
export const MOVED_ADDRESS_DAYS = 30
const NOTICE_DAYS = 365
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const COOKIE = 'google_address'

type Profile = { sub: string; email: string; name: string; picture: string | null }
type Question = Profile & { userId: string; askedAt: number; callbackURL: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Google's profile, when it confirms the address. */
function confirmedProfile(raw: unknown): Profile | null {
  if (!isRecord(raw) || raw.email_verified !== true) return null
  if (typeof raw.sub !== 'string' || !raw.sub || typeof raw.email !== 'string' || !raw.email) return null
  const picture = typeof raw.picture === 'string' && raw.picture.startsWith('https://') && raw.picture.length <= 2000 ? raw.picture : null
  return { sub: raw.sub, email: raw.email.toLowerCase(), name: typeof raw.name === 'string' ? raw.name : '', picture }
}

function readQuestion(value: string): Question | null {
  try {
    const raw: unknown = JSON.parse(value)
    if (!isRecord(raw)) return null
    const { sub, email, name, picture, userId, askedAt, callbackURL } = raw
    if (typeof sub !== 'string' || typeof email !== 'string' || typeof name !== 'string' || typeof userId !== 'string') return null
    if (typeof askedAt !== 'number' || typeof callbackURL !== 'string') return null
    return { sub, email, name, picture: typeof picture === 'string' ? picture : null, userId, askedAt, callbackURL }
  } catch {
    return null
  }
}

/** What /google-address/connect takes, as a Standard Schema (Better Auth's endpoints read any), so the kit needs no validator. */
const CONNECT_BODY = {
  '~standard': {
    version: 1 as const,
    vendor: 'kit',
    types: undefined as { input: { password?: string }; output: { password?: string } } | undefined,
    validate(value: unknown): { value: { password?: string } } | { issues: { message: string }[] } {
      const password = isRecord(value) ? value.password : undefined
      if (password === undefined) return { value: {} }
      // As long as the longest password: a huge one is never hashed.
      if (typeof password !== 'string' || password.length > PASSWORD.max) return { issues: [{ message: 'Invalid password' }] }
      return { value: { password } }
    },
  },
}

async function hash(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const questionKey = async (token: string) => `google-address:${await hash(token)}`
const movedKey = async (email: string) => `moved-address:${await hash(email.toLowerCase())}`
const noticeKey = (userId: string) => `address-notice:${userId}`

type User = {
  id: string
  email: string
  emailVerified: boolean
  image?: string | null | undefined
  banned?: boolean | null | undefined
  banExpires?: Date | string | null | undefined
}
type Account = { providerId: string; password?: string | null | undefined }
type Verification = { value: string; expiresAt: Date | string }
/** The parts of Better Auth's context this plugin uses. */
type Context = {
  secret: string
  internalAdapter: {
    findUserByEmail(email: string, options: { includeAccounts: boolean }): Promise<{ user: User; accounts: Account[] } | null>
    findUserById(id: string): Promise<User | null>
    findAccountByKey(key: { providerId: string; accountId: string }): Promise<unknown>
    updateUser(id: string, data: Record<string, unknown>): Promise<unknown>
    deleteUserSessions(userId: string): Promise<unknown>
    deleteSession(token: string): Promise<unknown>
    createVerificationValue(data: { identifier: string; value: string; expiresAt: Date }): Promise<unknown>
    findVerificationValue(identifier: string): Promise<Verification | null>
    consumeVerificationValue(identifier: string): Promise<Verification | null>
    deleteVerificationByIdentifier(identifier: string): Promise<unknown>
  }
  adapter: {
    update(input: { model: string; where: { field: string; value: unknown }[]; update: Record<string, unknown> }): Promise<unknown>
    deleteMany(input: { model: string; where: { field: string; value: unknown }[] }): Promise<unknown>
  }
  password: { verify(input: { hash: string; password: string }): Promise<boolean>; hash(password: string): Promise<string> }
  createAuthCookie(name: string, options: { maxAge: number }): { name: string; attributes: Record<string, unknown> }
}
type Ctx = {
  context: unknown
  getSignedCookie(name: string, secret: string): Promise<string | null | false | undefined>
  setCookie(name: string, value: string, options: Record<string, unknown>): unknown
}
const contextOf = (ctx: { context: unknown }) => ctx.context as Context

const refuse = (code: string, status: 'BAD_REQUEST' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'TOO_MANY_REQUESTS' = 'BAD_REQUEST') =>
  APIError.from(status, { code, message: code })

/** Suspended now, as the admin plugin counts it: an expired suspension is over. */
const suspended = (user: User) => Boolean(user.banned) && !(user.banExpires && new Date(user.banExpires).getTime() < Date.now())

const passwordOf = (accounts: readonly Account[]) => accounts.find((account) => account.providerId === 'credential')?.password ?? null

export type AddressInUseOptions = {
  /** New accounts are open (`SIGN_UP`): "No" makes one. */
  signUp: boolean
  /** Counts password tries on an account, in the same count as sign-in with that address (accountSignInLimit). */
  countSignIn?: ((login: string, storage: BetterAuthRateLimitStorage) => Promise<boolean>) | undefined
  storage: BetterAuthRateLimitStorage
}

/** The plugin, and what Google's provider needs (`mapProfileToUser`) so the profile can wait for the answer. */
export function addressInUse(options: AddressInUseOptions) {
  // Google's profile for the callback being answered, kept under that request's own state object.
  const profiles = new WeakMap<object, Profile>()

  async function rememberProfile(raw: unknown): Promise<Record<string, never>> {
    const state: unknown = await getOAuthState().catch(() => null)
    const profile = confirmedProfile(raw)
    if (isRecord(state) && profile) profiles.set(state, profile)
    return {}
  }

  /** The question waiting in this browser, or null. `token` finds it again to spend it. */
  async function waiting(ctx: Ctx): Promise<{ token: string; question: Question } | null> {
    const context = contextOf(ctx)
    const token = await ctx.getSignedCookie(context.createAuthCookie(COOKIE, { maxAge: 0 }).name, context.secret).catch(() => null)
    if (typeof token !== 'string' || !token) return null
    const row = await context.internalAdapter.findVerificationValue(await questionKey(token))
    if (!row || new Date(row.expiresAt).getTime() <= Date.now()) return null
    const question = readQuestion(row.value)
    return question ? { token, question } : null
  }

  /**
   * The account that has the address, only while it is still the one the question was about and still unconfirmed,
   * and while that Google account is still connected to none (another tab may have connected it since).
   */
  async function holderOf(context: Context, question: Question) {
    if (await context.internalAdapter.findAccountByKey({ providerId: 'google', accountId: question.sub })) return null
    const found = await context.internalAdapter.findUserByEmail(question.email, { includeAccounts: true })
    return found && found.user.id === question.userId && !found.user.emailVerified ? found : null
  }

  /** Changes that account in one statement, only if it is still as the question found it. */
  async function change(context: Context, holder: User, update: Record<string, unknown>) {
    const changed = await context.adapter.update({
      model: 'user',
      where: [
        { field: 'id', value: holder.id },
        { field: 'email', value: holder.email },
        { field: 'emailVerified', value: false },
      ],
      update,
    })
    if (!changed) throw refuse(ADDRESS_CODES.expired)
  }

  function forget(ctx: Ctx) {
    const cookie = contextOf(ctx).createAuthCookie(COOKIE, { maxAge: 0 })
    ctx.setCookie(cookie.name, '', { ...cookie.attributes, maxAge: 0 })
  }

  /** Spends the question: only one answer can, whatever arrives at the same time. */
  async function spend(ctx: Ctx, token: string) {
    const spent = await contextOf(ctx).internalAdapter.consumeVerificationValue(await questionKey(token))
    if (!spent) throw refuse(ADDRESS_CODES.expired)
    forget(ctx)
  }

  /** Better Auth's own Google sign-in, with the profile that waited: every hook of a normal one runs. */
  async function finish(ctx: Parameters<typeof handleOAuthUserInfo>[0], question: Question) {
    const result = await handleOAuthUserInfo(ctx, {
      userInfo: {
        id: question.sub,
        email: question.email,
        emailVerified: true,
        name: question.name,
        ...(question.picture ? { image: question.picture } : {}),
      },
      account: { providerId: 'google', accountId: question.sub },
      callbackURL: question.callbackURL,
      disableSignUp: !options.signUp,
      source: { method: 'oauth', oauth: { providerId: 'google' } },
    })
    if (result.error || !result.data) throw refuse((result.error || 'unable to sign in').replaceAll(' ', '_'), 'UNAUTHORIZED')
    await setSessionCookie(ctx, result.data)
  }

  const plugin = {
    id: 'address-in-use',
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            delete: {
              // Nothing about an address outlives either account.
              async after(user: { id: string; email: string }, ctx: { context: unknown } | null) {
                if (!ctx) return
                const { adapter, internalAdapter } = contextOf(ctx)
                await internalAdapter.deleteVerificationByIdentifier(noticeKey(user.id))
                await adapter.deleteMany({ model: 'verification', where: [{ field: 'value', value: `moved:${user.id}` }] })
                if (!isPlaceholderEmail(user.email)) await internalAdapter.deleteVerificationByIdentifier(await movedKey(user.email))
              },
            },
          },
        },
      },
    }),
    endpoints: {
      /** The question waiting in this browser: the address (theirs, Google says) and whether a new account can be made. */
      googleAddress: createAuthEndpoint('/google-address', { method: 'GET' }, async (ctx) => {
        ctx.setHeader('cache-control', 'no-store')
        const found = await waiting(ctx)
        if (!found || !(await holderOf(contextOf(ctx), found.question))) return ctx.json(null)
        return ctx.json({ email: found.question.email, canCreate: options.signUp })
      }),

      /** "Yes, it's mine": the account's password, or a sign-in to it made after the question (a passkey). */
      googleAddressConnect: createAuthEndpoint('/google-address/connect', { method: 'POST', body: CONNECT_BODY }, async (ctx) => {
        const context = contextOf(ctx)
        const found = await waiting(ctx)
        const holder = found && (await holderOf(context, found.question))
        if (!found || !holder) throw refuse(ADDRESS_CODES.expired)
        const { question, token } = found
        const { password } = ctx.body
        if (password !== undefined) {
          if (options.countSignIn && !(await options.countSignIn(question.email, options.storage)))
            throw refuse('TOO_MANY_REQUESTS', 'TOO_MANY_REQUESTS')
          const stored = passwordOf(holder.accounts)
          // An account without a password takes as long to refuse as one with another password.
          if (!stored) await context.password.hash(password)
          if (!stored || !(await context.password.verify({ hash: stored, password }))) throw refuse('INVALID_PASSWORD', 'UNAUTHORIZED')
        } else {
          // Never an older session: someone could have signed this browser in to their own account beforehand.
          const session = await getSessionFromCtx(ctx, { disableCookieCache: true })
          const since = Math.floor(question.askedAt / 1000) * 1000
          if (!session || new Date(session.session.createdAt).getTime() < since) throw refuse(ADDRESS_CODES.proof, 'UNAUTHORIZED')
          if (session.user.id !== holder.user.id) {
            await context.internalAdapter.deleteSession(session.session.token)
            deleteSessionCookie(ctx)
            throw refuse(ADDRESS_CODES.otherAccount, 'UNAUTHORIZED')
          }
        }
        if (suspended(holder.user)) throw refuse('BANNED_USER', 'FORBIDDEN')
        // One Google account each. Said only after the proof, and the question still waits: "no" is left.
        if (holder.accounts.some((account) => account.providerId === 'google')) throw refuse('GOOGLE_ALREADY_CONNECTED')
        await spend(ctx, token)
        await change(context, holder.user, {
          emailVerified: true,
          ...(!holder.user.image && question.picture ? { image: question.picture } : {}),
        })
        await context.internalAdapter.deleteUserSessions(holder.user.id)
        await finish(ctx, question)
        return ctx.json({ redirect: question.callbackURL })
      }),

      /** "No, or I can't get into it": a new account gets the address, the other one keeps everything else. */
      googleAddressNew: createAuthEndpoint('/google-address/new', { method: 'POST' }, async (ctx) => {
        const context = contextOf(ctx)
        if (!options.signUp) throw refuse('signup_disabled', 'FORBIDDEN')
        const found = await waiting(ctx)
        const holder = found && (await holderOf(context, found.question))
        if (!found || !holder) throw refuse(ADDRESS_CODES.expired)
        const { question, token } = found
        await spend(ctx, token)
        const { id } = holder.user
        const { internalAdapter } = context
        const placeholder = placeholderEmail()
        const now = Date.now()
        const key = await movedKey(question.email)
        const notes = [
          { identifier: key, value: `moved:${id}`, expiresAt: new Date(now + MOVED_ADDRESS_DAYS * DAY) },
          { identifier: noticeKey(id), value: `moved:${id}`, expiresAt: new Date(now + NOTICE_DAYS * DAY) },
        ]
        // Written first: if the server stops halfway, the first account's owner still gets in and is told. Until the
        // address really moves they have no effect, so nothing below removes them: another browser's "no" may have
        // won in the meantime, and they are its notes too.
        for (const { identifier } of notes) await internalAdapter.deleteVerificationByIdentifier(identifier)
        for (const note of notes) await internalAdapter.createVerificationValue(note)
        await change(context, holder.user, { email: placeholder })
        try {
          await finish(ctx, question)
        } catch (error) {
          // The address goes back where it was, unless the new account was made after all and has it.
          try {
            if (!(await internalAdapter.findUserByEmail(question.email, { includeAccounts: false }))) {
              await context.adapter.update({
                model: 'user',
                where: [
                  { field: 'id', value: id },
                  { field: 'email', value: placeholder },
                ],
                update: { email: holder.user.email },
              })
            }
          } catch {
            // Its owner keeps the note and the 30 days; what went wrong first is what gets answered.
          }
          throw error
        }
        return ctx.json({ redirect: question.callbackURL })
      }),

      /** Whether the signed-in person still has to be told that their address was removed. */
      addressNotice: createAuthEndpoint('/address-notice', { method: 'GET' }, async (ctx) => {
        ctx.setHeader('cache-control', 'no-store')
        const session = await getSessionFromCtx(ctx)
        if (!session) return ctx.json({ removed: false })
        const { internalAdapter } = contextOf(ctx)
        const row = await internalAdapter.findVerificationValue(noticeKey(session.user.id))
        if (!row || new Date(row.expiresAt).getTime() <= Date.now()) return ctx.json({ removed: false })
        const user = await internalAdapter.findUserById(session.user.id)
        return ctx.json({ removed: user !== null && isPlaceholderEmail(user.email) })
      }),

      /** They read it: never shown again. */
      addressNoticeSeen: createAuthEndpoint('/address-notice/seen', { method: 'POST' }, async (ctx) => {
        const session = await getSessionFromCtx(ctx)
        if (!session) throw refuse('UNAUTHORIZED', 'UNAUTHORIZED')
        await contextOf(ctx).internalAdapter.deleteVerificationByIdentifier(noticeKey(session.user.id))
        return ctx.json({ removed: false })
      }),
    },
    hooks: {
      before: [
        {
          // Sign-in with an address that was moved: the account that has it now goes first, then the one it was taken off.
          matcher: (ctx) => ctx.path === '/sign-in/email',
          handler: createAuthMiddleware(async (ctx) => {
            const body: unknown = ctx.body
            if (!isRecord(body) || typeof body.email !== 'string' || typeof body.password !== 'string') return
            const context = contextOf(ctx)
            const row = await context.internalAdapter.findVerificationValue(await movedKey(body.email))
            if (!row || new Date(row.expiresAt).getTime() <= Date.now() || !row.value.startsWith('moved:')) return
            const current = await context.internalAdapter.findUserByEmail(body.email.toLowerCase(), { includeAccounts: true })
            const stored = current && passwordOf(current.accounts)
            if (stored && (await context.password.verify({ hash: stored, password: body.password }))) return
            const old = await context.internalAdapter.findUserById(row.value.slice('moved:'.length))
            // Better Auth checks the password itself, on the account's own (hidden) address.
            if (old && isPlaceholderEmail(old.email)) return { context: { body: { ...body, email: old.email } } }
            return
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === '/callback/:id',
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = (ctx.context as { returned?: unknown }).returned
            const location = isAPIError(returned) ? new Headers(returned.headers as HeadersInit).get('location') : null
            // Better Auth lets "/.//evil.example" through as "//evil.example", which leaves the site: no question there.
            if (!location || (!/^https?:\/\//.test(location) && !safeRedirect(location))) return
            const base = 'https://this-site.invalid'
            const target = new URL(location, base)
            if (target.searchParams.get('error') !== 'account_not_linked') return
            const state: unknown = await getOAuthState().catch(() => null)
            const profile = isRecord(state) ? profiles.get(state) : undefined
            if (!isRecord(state) || !profile || state.link) return
            const context = contextOf(ctx)
            const holder = await context.internalAdapter.findUserByEmail(profile.email, { includeAccounts: false })
            // A confirmed address is never up for the question: the refusal stays.
            if (!holder || holder.user.emailVerified) return
            const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '')
            const question: Question = {
              ...profile,
              userId: holder.user.id,
              askedAt: Date.now(),
              callbackURL: safeRedirect(state.callbackURL) ?? '/',
            }
            await context.internalAdapter.createVerificationValue({
              identifier: await questionKey(token),
              value: JSON.stringify(question),
              expiresAt: new Date(Date.now() + ADDRESS_QUESTION_MINUTES * MINUTE),
            })
            const cookie = context.createAuthCookie(COOKIE, { maxAge: ADDRESS_QUESTION_MINUTES * 60 })
            await ctx.setSignedCookie(cookie.name, token, context.secret, cookie.attributes)
            target.searchParams.set('error', ADDRESS_IN_USE_ERROR)
            throw ctx.redirect(target.origin === base ? `${target.pathname}${target.search}${target.hash}` : target.href)
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
  return { plugin, rememberProfile }
}

/**
 * Sign-up without an address, for an app that sends no email (owner, 2026-12-22): there it would only be a second
 * username, and anyone can type anyone's. One sent anyway (an older app build) is dropped, never kept.
 */
export function noEmailAtSignUp() {
  return {
    id: 'no-email-at-sign-up',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/sign-up/email',
          handler: createAuthMiddleware(async (ctx) => {
            const body: unknown = ctx.body
            if (!isRecord(body) || (typeof body.email === 'string' && isPlaceholderEmail(body.email))) return
            return { context: { body: { ...body, email: placeholderEmail() } } }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
