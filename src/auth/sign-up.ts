/**
 * What a sign-up form may send, and how its tries are counted.
 *
 * - **A refused try isn't a new account.** A form that is refused before anything is made (a taken username, a short password, half
 *   an email address) counts as a try (`/sign-up/tries`). Only what goes on to Better Auth counts as a sign-up, so finding a free
 *   username never uses up the few accounts an address may make.
 * - **No faster way to list usernames.** Every try also counts with the live username check, which anyone with an account can use:
 *   one address never learns more names in a minute than that allows. Whether an email address has an account is still only told by a
 *   try that counts as a sign-up.
 * - **Names, email addresses and pictures** follow the kit's own rules, whoever sends them.
 */
import type { AuthContext, BetterAuthPlugin, BetterAuthRateLimitStorage } from 'better-auth'
import { APIError, createAuthEndpoint, getIP } from 'better-auth/api'
import { Effect } from 'effect'
import { heldByOthers } from './held-names'
import { displayNameErrorCode, isGooglePicture, isReservedUsername, PASSWORD, usernameErrorCode } from './rules'
import { answerTo, Refused, settle } from './run'

const PATH = '/sign-up/email'
/** The longest address that mail can be sent to. */
const EMAIL_MAX = 254

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Half an address, or none. Better Auth's own check is stricter, and comes after. */
const badEmail = (email: string) => email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

/** What is wrong with the form itself, as Better Auth's code or the kit's, or null. Nothing is looked up. */
function formProblem(form: Record<string, unknown>, asksEmail: boolean): string | null {
  const { username, password, email, name } = form
  if (typeof username === 'string') {
    const problem = usernameErrorCode(username.toLowerCase())
    if (problem) return problem
  }
  if (asksEmail && typeof email === 'string' && badEmail(email)) return 'INVALID_EMAIL'
  if (typeof password === 'string' && password.length < PASSWORD.min) return 'PASSWORD_TOO_SHORT'
  if (typeof password === 'string' && password.length > PASSWORD.max) return 'PASSWORD_TOO_LONG'
  return typeof name === 'string' && name.trim() ? displayNameErrorCode(name) : null
}

/**
 * A new account's name, address and picture, from a sign-up form. A name or an address that breaks the rules is refused; without a name
 * the account gets its username. No form asks for a picture: one that isn't Google's is left out, since every reader of a page that
 * shows it would call an address its maker chose.
 */
export function signUpFields(
  user: { name: string; email: string; image?: unknown },
  username: unknown,
): { name: string; image: string | null } {
  const name = user.name.trim() || (typeof username === 'string' ? username : '')
  const problem = user.email.length > EMAIL_MAX ? 'INVALID_EMAIL' : displayNameErrorCode(name)
  if (problem) throw answerTo(new Refused({ code: problem, status: 'BAD_REQUEST' }))
  return { name, image: isGooglePicture(user.image) ? user.image : null }
}

type FormSchema = {
  readonly version: 1
  readonly vendor: string
  readonly types?: { readonly input: Record<string, unknown>; readonly output: Record<string, unknown> } | undefined
  readonly validate: (value: unknown) => { value: Record<string, unknown> } | { issues: { message: string }[] }
}
/** The endpoint's body, as a Standard Schema: any object. Each field is looked at by formProblem. */
const FORM_BODY: { readonly '~standard': FormSchema } = {
  '~standard': {
    version: 1,
    vendor: 'kit',
    validate: (value) => (isRecord(value) ? { value } : { issues: [{ message: 'Invalid form' }] }),
  },
}

type Rule = { window: number; max: number }

export type SignUpTriesOptions = {
  /** RATE_LIMIT_RULES (kit/auth). */
  rules: Readonly<Record<'/sign-up/tries' | '/is-username-available' | typeof PATH, Rule>>
  /** The app's own reserved usernames. */
  reserved: readonly string[]
  /** `usernameChanges` is on, so a name can be held by somebody who left it. */
  holds: boolean
  /** Whether an address that is sent is used at all (`signUpEmail`). */
  asksEmail: boolean
  /** New accounts are open. When they aren't, no question about a name is answered here. */
  open: boolean
  /** Counts the phone app's sign-ups, which come through /api/auth. Null leaves them to Better Auth, which counts every try as a sign-up. */
  storage: BetterAuthRateLimitStorage | null
}

export function signUpTries(options: SignUpTriesOptions) {
  const problem = Effect.fnUntraced(function* ({ adapter }: AuthContext, form: Record<string, unknown>) {
    if (!options.open) return null
    const wrong = formProblem(form, options.asksEmail)
    if (wrong || typeof form.username !== 'string') return wrong
    const name = form.username.toLowerCase()
    const taken =
      isReservedUsername(name, options.reserved) ||
      (yield* Effect.promise(() => adapter.findOne({ model: 'user', where: [{ field: 'username', value: name }] }))) !== null ||
      (options.holds && (yield* heldByOthers(adapter, [name], null)).size > 0)
    return taken ? 'USERNAME_IS_ALREADY_TAKEN' : null
  })

  /** One sign-up through /api/auth, before Better Auth sees it: the answer that refuses it, or null. */
  const refusal = Effect.fnUntraced(function* (request: Request, context: AuthContext, storage: BetterAuthRateLimitStorage) {
    const ip = getIP(request, context.options) ?? 'no-trusted-ip'
    const counted = Effect.fnUntraced(function* (path: keyof SignUpTriesOptions['rules']) {
      const rule = options.rules[path]
      const { allowed, retryAfter } = yield* Effect.promise(async () => storage.consume(`${ip}|${path}`, rule))
      if (allowed) return null
      const headers = { 'X-Retry-After': String(retryAfter ?? rule.window) }
      return Response.json({ code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Please try again later.' }, { status: 429, headers })
    })
    const over = (yield* counted('/sign-up/tries')) ?? (yield* counted('/is-username-available'))
    if (over) return over
    // Anything but JSON is Better Auth's to read, and counts as a sign-up.
    const form: unknown = yield* Effect.promise(() =>
      request
        .clone()
        .json()
        .catch(() => null),
    )
    const code = isRecord(form) ? yield* problem(context, form) : null
    return code ? Response.json({ code, message: code }, { status: 400 }) : yield* counted(PATH)
  })

  return {
    id: 'sign-up-tries',
    async onRequest(request, context) {
      const { storage } = options
      if (!storage || request.method !== 'POST') return
      if (new URL(request.url).pathname !== `${new URL(context.baseURL).pathname.replace(/\/+$/, '')}${PATH}`) return
      const response = await settle(refusal(request, context, storage))
      return response ? { response } : undefined
    },
    endpoints: {
      /** For kit/auth/server, which counts the try first. It has no address: a browser can't ask. */
      signUpProblem: createAuthEndpoint.serverOnly({ method: 'POST', body: FORM_BODY }, async (ctx) =>
        ctx.json({ code: await settle(problem(ctx.context, ctx.body)) }),
      ),
    },
  } satisfies BetterAuthPlugin
}
