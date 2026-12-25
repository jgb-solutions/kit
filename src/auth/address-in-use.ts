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
import type { AuthContext, BetterAuthPlugin, BetterAuthRateLimitStorage } from 'better-auth'
import { createAuthEndpoint, createAuthMiddleware, getOAuthState, getSessionFromCtx, isAPIError } from 'better-auth/api'
import { deleteSessionCookie, setSessionCookie } from 'better-auth/cookies'
import { handleOAuthUserInfo } from 'better-auth/oauth2'
import { Clock, Effect } from 'effect'
import {
  ACCOUNT_NOT_LINKED,
  ADDRESS_CODES,
  ADDRESS_IN_USE_ERROR,
  ASK_ADDRESS_HEADER,
  authErrorCode,
  isPlaceholderEmail,
  PASSWORD,
  placeholderEmail,
  safeRedirect,
} from './rules'
import { Refused, run } from './run'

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

/** What a token says. It proves nothing by itself: only for one that Better Auth has checked. */
function claimsOf(token: string): unknown {
  try {
    const part = (token.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/')
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (char) => char.charCodeAt(0))))
  } catch {
    return null
  }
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

type Connect = { password?: string }
type ConnectSchema = {
  readonly version: 1
  readonly vendor: string
  readonly types?: { readonly input: Connect; readonly output: Connect } | undefined
  readonly validate: (value: unknown) => { value: Connect } | { issues: { message: string }[] }
}
/** What /google-address/connect takes, as a Standard Schema (Better Auth's endpoints read any), so the kit needs no validator. */
const CONNECT_BODY: { readonly '~standard': ConnectSchema } = {
  '~standard': {
    version: 1,
    vendor: 'kit',
    validate(value) {
      const password = isRecord(value) ? value.password : undefined
      if (password === undefined) return { value: {} }
      // As long as the longest password: a huge one is never hashed.
      if (typeof password !== 'string' || password.length > PASSWORD.max) return { issues: [{ message: 'Invalid password' }] }
      return { value: { password } }
    },
  },
}

const hash = Effect.fnUntraced(function* (text: string) {
  const digest = yield* Effect.promise(() => globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
})

const questionKey = (token: string) => Effect.map(hash(token), (hashed) => `google-address:${hashed}`)
const movedKey = (email: string) => Effect.map(hash(email.toLowerCase()), (hashed) => `moved-address:${hashed}`)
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
type Holder = { user: User; accounts: readonly Account[] }
type Ctx = Parameters<typeof getSessionFromCtx>[0]

const refuse = (code: string, status: Refused['status'] = 'BAD_REQUEST') => new Refused({ code, status })

/** A note in Better Auth's verification table that isn't over, or null. */
const noteAt = Effect.fnUntraced(function* ({ internalAdapter }: AuthContext, identifier: string) {
  const row = yield* Effect.promise(() => internalAdapter.findVerificationValue(identifier))
  return row && new Date(row.expiresAt).getTime() > (yield* Clock.currentTimeMillis) ? row : null
})
const removeNote = ({ internalAdapter }: AuthContext, identifier: string) =>
  Effect.promise(() => internalAdapter.deleteVerificationByIdentifier(identifier))

/** Suspended now, as the admin plugin counts it: an expired suspension is over. */
const suspended = (user: User, now: number) => Boolean(user.banned) && !(user.banExpires && new Date(user.banExpires).getTime() < now)

const passwordOf = (accounts: readonly Account[]) => accounts.find((account) => account.providerId === 'credential')?.password ?? null

export type AddressInUseOptions = {
  /** New accounts are open (`SIGN_UP`): "No" makes one. */
  signUp: boolean
  /** Phone apps may ask it too: kit/auth/expo's `signInWithGoogle(token, { nonce, askAddress: true })`. */
  phone?: boolean | undefined
  /** Counts password tries on an account, in the same count as sign-in with that address (accountSignInLimit). */
  countSignIn?: ((login: string, storage: BetterAuthRateLimitStorage) => Promise<boolean>) | undefined
  storage: BetterAuthRateLimitStorage
}

/** The question waiting in this browser, or null. `token` finds it again to spend it. */
const waiting = Effect.fnUntraced(function* (ctx: Ctx) {
  const { context } = ctx
  const { name } = context.createAuthCookie(COOKIE, { maxAge: 0 })
  const token = yield* Effect.promise(() => ctx.getSignedCookie(name, context.secret).catch(() => null))
  if (typeof token !== 'string' || !token) return null
  const row = yield* noteAt(context, yield* questionKey(token))
  const question = row && readQuestion(row.value)
  return question ? { token, question } : null
})

/**
 * The account that has the address, only while it is still the one the question was about and still unconfirmed,
 * and while that Google account is still connected to none (another tab may have connected it since).
 */
const holderOf = Effect.fnUntraced(function* ({ internalAdapter }: AuthContext, question: Question): Effect.fn.Return<Holder | null> {
  if (yield* Effect.promise(() => internalAdapter.findAccountByKey({ providerId: 'google', accountId: question.sub }))) return null
  const found = yield* Effect.promise(() => internalAdapter.findUserByEmail(question.email, { includeAccounts: true }))
  return found && found.user.id === question.userId && !found.user.emailVerified ? found : null
})

/** The question and the account it is about, or refused: there is nothing left to answer. */
const asked = Effect.fnUntraced(function* (ctx: Ctx) {
  const found = yield* waiting(ctx)
  const holder = found && (yield* holderOf(ctx.context, found.question))
  if (!found || !holder) return yield* refuse(ADDRESS_CODES.expired)
  return { ...found, holder }
})

/** Changes that account in one statement, only if it is still as the question found it. */
const change = Effect.fnUntraced(function* ({ adapter }: AuthContext, holder: User, update: Record<string, unknown>) {
  const changed: unknown = yield* Effect.promise(() =>
    adapter.update({
      model: 'user',
      where: [
        { field: 'id', value: holder.id },
        { field: 'email', value: holder.email },
        { field: 'emailVerified', value: false },
      ],
      update,
    }),
  )
  if (!changed) return yield* refuse(ADDRESS_CODES.expired)
})

/** Spends the question: only one answer can, whatever arrives at the same time. */
const spend = Effect.fnUntraced(function* (ctx: Ctx, token: string) {
  const key = yield* questionKey(token)
  const spent = yield* Effect.promise(() => ctx.context.internalAdapter.consumeVerificationValue(key))
  if (!spent) return yield* refuse(ADDRESS_CODES.expired)
  const cookie = ctx.context.createAuthCookie(COOKIE, { maxAge: 0 })
  ctx.setCookie(cookie.name, '', { ...cookie.attributes, maxAge: 0 })
})

/** "Yes" with a password: that account's. */
const provenByPassword = Effect.fnUntraced(function* (
  { password: passwords }: AuthContext,
  { question, holder }: { question: Question; holder: Holder },
  password: string,
  { countSignIn, storage }: AddressInUseOptions,
) {
  if (countSignIn && !(yield* Effect.promise(async () => countSignIn(question.email, storage))))
    return yield* refuse('TOO_MANY_REQUESTS', 'TOO_MANY_REQUESTS')
  const stored = passwordOf(holder.accounts)
  // An account without a password takes as long to refuse as one with another password.
  if (!stored) yield* Effect.promise(async () => passwords.hash(password))
  if (!stored || !(yield* Effect.promise(async () => passwords.verify({ hash: stored, password }))))
    return yield* refuse('INVALID_PASSWORD', 'UNAUTHORIZED')
})

/**
 * "Yes" with a sign-in to that account, made after the question. Never an older session: someone could have signed
 * this browser in to their own account beforehand.
 */
const provenBySession = Effect.fnUntraced(function* (ctx: Ctx, { question, holder }: { question: Question; holder: Holder }) {
  const session = yield* Effect.promise(() => getSessionFromCtx(ctx, { disableCookieCache: true }))
  const since = Math.floor(question.askedAt / 1000) * 1000
  if (!session || new Date(session.session.createdAt).getTime() < since) return yield* refuse(ADDRESS_CODES.proof, 'UNAUTHORIZED')
  if (session.user.id === holder.user.id) return
  yield* Effect.promise(() => ctx.context.internalAdapter.deleteSession(session.session.token))
  deleteSessionCookie(ctx)
  return yield* refuse(ADDRESS_CODES.otherAccount, 'UNAUTHORIZED')
})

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

  /** Better Auth's own Google sign-in, with the profile that waited: every hook of a normal one runs. */
  const finish = Effect.fnUntraced(function* (ctx: Ctx, question: Question) {
    const result = yield* Effect.promise(() =>
      handleOAuthUserInfo(ctx, {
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
      }),
    )
    if (result.error || !result.data) return yield* refuse((result.error || 'unable to sign in').replaceAll(' ', '_'), 'UNAUTHORIZED')
    const { data } = result
    yield* Effect.promise(() => setSessionCookie(ctx, data))
  })

  const connect = Effect.fnUntraced(function* (ctx: Ctx, password: string | undefined): Effect.fn.Return<string, Refused> {
    const { context } = ctx
    const answer = yield* asked(ctx)
    const { question, holder } = answer
    yield* password === undefined ? provenBySession(ctx, answer) : provenByPassword(context, answer, password, options)
    if (suspended(holder.user, yield* Clock.currentTimeMillis)) return yield* refuse('BANNED_USER', 'FORBIDDEN')
    // One Google account each. Said only after the proof, and the question still waits: "no" is left.
    if (holder.accounts.some((account) => account.providerId === 'google')) return yield* refuse('GOOGLE_ALREADY_CONNECTED')
    yield* spend(ctx, answer.token)
    // The other devices first: once the address is confirmed, Google opens the account without asking, and nothing would end them.
    yield* Effect.promise(() => context.internalAdapter.deleteUserSessions(holder.user.id))
    yield* change(context, holder.user, {
      emailVerified: true,
      ...(!holder.user.image && question.picture ? { image: question.picture } : {}),
    })
    yield* finish(ctx, question)
    return question.callbackURL
  })

  const makeNew = Effect.fnUntraced(function* (ctx: Ctx): Effect.fn.Return<string, Refused> {
    if (!options.signUp) return yield* refuse('signup_disabled', 'FORBIDDEN')
    const { context } = ctx
    const { internalAdapter, adapter } = context
    const { question, token, holder } = yield* asked(ctx)
    yield* spend(ctx, token)
    const { id } = holder.user
    const placeholder = placeholderEmail()
    const now = yield* Clock.currentTimeMillis
    const notes = [
      { identifier: yield* movedKey(question.email), value: `moved:${id}`, expiresAt: new Date(now + MOVED_ADDRESS_DAYS * DAY) },
      { identifier: noticeKey(id), value: `moved:${id}`, expiresAt: new Date(now + NOTICE_DAYS * DAY) },
    ]
    // Written first: if the server stops halfway, the first account's owner still gets in and is told. Until the
    // address really moves they have no effect, so nothing below removes them: another browser's "no" may have
    // won in the meantime, and they are its notes too. Nor does anything clear older ones: the newest counts.
    for (const note of notes) yield* Effect.promise(() => internalAdapter.createVerificationValue(note))
    yield* change(context, holder.user, { email: placeholder })
    /** The address goes back where it was, unless the new account was made after all and has it. */
    const giveBack = Effect.promise(async () => {
      if (await internalAdapter.findUserByEmail(question.email, { includeAccounts: false })) return
      await adapter.update({
        model: 'user',
        where: [
          { field: 'id', value: id },
          { field: 'email', value: placeholder },
        ],
        update: { email: holder.user.email },
      })
    })
    // When that fails too, its owner keeps the note and the 30 days; what went wrong first is what gets answered.
    yield* finish(ctx, question).pipe(Effect.onError(() => Effect.catchCause(giveBack, () => Effect.void)))
    return question.callbackURL
  })

  /** Whether the signed-in person still has to be told that their address was removed. */
  const mustBeTold = Effect.fnUntraced(function* (ctx: Ctx) {
    const session = yield* Effect.promise(() => getSessionFromCtx(ctx))
    if (!session || !(yield* noteAt(ctx.context, noticeKey(session.user.id)))) return false
    const user = yield* Effect.promise(() => ctx.context.internalAdapter.findUserById(session.user.id))
    return user !== null && isPlaceholderEmail(user.email)
  })

  const noticeSeen = Effect.fnUntraced(function* (ctx: Ctx): Effect.fn.Return<void, Refused> {
    const session = yield* Effect.promise(() => getSessionFromCtx(ctx))
    if (!session) return yield* refuse('UNAUTHORIZED', 'UNAUTHORIZED')
    yield* removeNote(ctx.context, noticeKey(session.user.id))
  })

  /** Sign-in with an address that was moved: the hidden address of the account it was taken off, when that is the one to try. */
  const movedAddress = Effect.fnUntraced(function* ({ context }: Ctx, email: string, password: string) {
    const { internalAdapter } = context
    const row = yield* noteAt(context, yield* movedKey(email))
    if (!row?.value.startsWith('moved:')) return null
    // The account that has it now goes first.
    const current = yield* Effect.promise(() => internalAdapter.findUserByEmail(email.toLowerCase(), { includeAccounts: true }))
    const stored = current && passwordOf(current.accounts)
    if (stored && (yield* Effect.promise(async () => context.password.verify({ hash: stored, password })))) return null
    const old = yield* Effect.promise(() => internalAdapter.findUserById(row.value.slice('moved:'.length)))
    return old && isPlaceholderEmail(old.email) ? old.email : null
  })

  /** Keeps Google's answer for this browser or phone, when the address it confirms is up for the question. */
  const keep = Effect.fnUntraced(function* (ctx: Ctx, profile: Profile, callbackURL: string) {
    const { context } = ctx
    const holder = yield* Effect.promise(() => context.internalAdapter.findUserByEmail(profile.email, { includeAccounts: false }))
    // A confirmed address is never up for the question: the refusal stays.
    if (!holder || holder.user.emailVerified) return false
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '')
    const now = yield* Clock.currentTimeMillis
    const question: Question = {
      ...profile,
      userId: holder.user.id,
      askedAt: now,
      callbackURL,
    }
    const identifier = yield* questionKey(token)
    yield* Effect.promise(() =>
      context.internalAdapter.createVerificationValue({
        identifier,
        value: JSON.stringify(question),
        expiresAt: new Date(now + ADDRESS_QUESTION_MINUTES * MINUTE),
      }),
    )
    const cookie = context.createAuthCookie(COOKIE, { maxAge: ADDRESS_QUESTION_MINUTES * 60 })
    yield* Effect.promise(async () => ctx.setSignedCookie(cookie.name, token, context.secret, cookie.attributes))
    return true
  })

  /** Turns the refusal in Better Auth's redirect into the question. Gives where to go instead, or null to leave it. */
  const ask = Effect.fnUntraced(function* (ctx: Ctx, returned: unknown) {
    const { context } = ctx
    const location = isAPIError(returned) ? new Headers(returned.headers).get('location') : null
    // Better Auth lets "/.//evil.example" through as "//evil.example", which leaves the site: no question there.
    if (!location || (!/^https?:\/\//.test(location) && !safeRedirect(location))) return null
    const base = 'https://this-site.invalid'
    const target = new URL(location, base)
    if (target.searchParams.get('error') !== 'account_not_linked') return null
    const state: unknown = yield* Effect.promise(() => getOAuthState().catch(() => null))
    const profile = isRecord(state) ? profiles.get(state) : undefined
    if (!isRecord(state) || !profile || state.link) return null
    if (!(yield* keep(ctx, profile, safeRedirect(state.callbackURL) ?? '/'))) return null
    target.searchParams.set('error', ADDRESS_IN_USE_ERROR)
    return target.origin === base ? `${target.pathname}${target.search}${target.hash}` : target.href
  })

  /**
   * The same for a phone app, which hands over Google's ID token itself. Better Auth gives this refusal only once it has checked the
   * token, so what the token says is Google's word. Only an app that can ask gets the question, and only with a nonce, which is spent
   * once: a token someone got hold of never answers anything. An older app keeps the refusal.
   */
  const askPhone = Effect.fnUntraced(function* (ctx: Ctx & { body?: unknown }, returned: unknown) {
    if (!options.phone || (ctx.request?.headers ?? ctx.headers)?.get(ASK_ADDRESS_HEADER) !== '1') return
    if (!isAPIError(returned) || authErrorCode(returned.body) !== ACCOUNT_NOT_LINKED) return
    const given = isRecord(ctx.body) && ctx.body.provider === 'google' && isRecord(ctx.body.idToken) ? ctx.body.idToken : null
    if (typeof given?.token !== 'string' || typeof given.nonce !== 'string' || !given.nonce) return
    const profile = confirmedProfile(claimsOf(given.token))
    if (profile && (yield* keep(ctx, profile, '/'))) return yield* refuse(ADDRESS_CODES.inUse, 'UNAUTHORIZED')
  })

  /** Nothing about an address outlives either account. */
  const forgetUser = Effect.fnUntraced(function* (context: AuthContext, user: { id: string; email: string }) {
    yield* removeNote(context, noticeKey(user.id))
    yield* Effect.promise(() =>
      context.adapter.deleteMany({ model: 'verification', where: [{ field: 'value', value: `moved:${user.id}` }] }),
    )
    if (!isPlaceholderEmail(user.email)) yield* removeNote(context, yield* movedKey(user.email))
  })

  const plugin = {
    id: 'address-in-use',
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            delete: {
              async after(user: { id: string; email: string }, ctx: { context: AuthContext } | null) {
                if (ctx) await run(forgetUser(ctx.context, user))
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
        const answer = asked(ctx).pipe(
          Effect.map(({ question }) => ({ email: question.email, canCreate: options.signUp })),
          Effect.catchTag('Refused', () => Effect.succeed(null)),
        )
        return ctx.json(await run(answer))
      }),

      /** "Yes, it's mine": the account's password, or a sign-in to it made after the question (a passkey). */
      googleAddressConnect: createAuthEndpoint('/google-address/connect', { method: 'POST', body: CONNECT_BODY }, async (ctx) =>
        ctx.json({ redirect: await run(connect(ctx, ctx.body.password)) }),
      ),

      /** "No, or I can't get into it": a new account gets the address, the other one keeps everything else. */
      googleAddressNew: createAuthEndpoint('/google-address/new', { method: 'POST' }, async (ctx) =>
        ctx.json({ redirect: await run(makeNew(ctx)) }),
      ),

      /** Whether the signed-in person still has to be told that their address was removed. */
      addressNotice: createAuthEndpoint('/address-notice', { method: 'GET' }, async (ctx) => {
        ctx.setHeader('cache-control', 'no-store')
        return ctx.json({ removed: await run(mustBeTold(ctx)) })
      }),

      /** They read it: never shown again. */
      addressNoticeSeen: createAuthEndpoint('/address-notice/seen', { method: 'POST' }, async (ctx) => {
        await run(noticeSeen(ctx))
        return ctx.json({ removed: false })
      }),
    },
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/sign-in/email',
          handler: createAuthMiddleware(async (ctx) => {
            const body: unknown = ctx.body
            if (!isRecord(body) || typeof body.email !== 'string' || typeof body.password !== 'string') return
            const email = await run(movedAddress(ctx, body.email, body.password))
            // Better Auth checks the password itself, on the account's own (hidden) address.
            return email === null ? undefined : { context: { body: { ...body, email } } }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === '/callback/:id',
          handler: createAuthMiddleware(async (ctx) => {
            const to = await run(ask(ctx, ctx.context.returned))
            if (to !== null) throw ctx.redirect(to)
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/sign-in/social',
          handler: createAuthMiddleware(async (ctx) => run(askPhone(ctx, ctx.context.returned))),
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
