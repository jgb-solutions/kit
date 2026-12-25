/**
 * Account rules every part of an app shares: the website, its server and the mobile app. Browser-safe
 * and dependency-free (no Better Auth, no validator), so a sign-up form can check a username with the
 * same rule the server uses.
 *
 *   import { USERNAME, usernameProblem, defineRoles } from '@jgb-solutions/kit/auth/rules'
 */

/** Usernames: 3 to 30 characters, lower-case letters, digits, dots and underscores (Better Auth's username plugin rule too). */
export const USERNAME = { min: 3, max: 30, pattern: /^[a-z0-9_.]+$/ } as const

/** Passwords: 12 to 128 characters. Long beats complicated; no other rules. */
export const PASSWORD = { min: 12, max: 128 } as const

/** Why a username can't be used, or null when it can. The app words the message. */
export function usernameProblem(username: string): 'too-short' | 'too-long' | 'characters' | null {
  if (username.length < USERNAME.min) return 'too-short'
  if (username.length > USERNAME.max) return 'too-long'
  if (!USERNAME.pattern.test(username)) return 'characters'
  return null
}

/**
 * Better Auth needs an email address per account. An account made without one gets
 * `<random>@users.invalid` (`.invalid` is reserved: it can never receive mail). It is never shown or mailed.
 */
export const PLACEHOLDER_EMAIL_DOMAIN = 'users.invalid'

export function isPlaceholderEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`)
}

/**
 * A new placeholder address, random enough never to collide. `randomId` defaults to the runtime's
 * `crypto.randomUUID`; React Native's Hermes has no global `crypto`, so an app there passes its own
 * (expo-crypto's `randomUUID`).
 */
export function placeholderEmail(randomId: () => string = () => globalThis.crypto.randomUUID()): string {
  return `${randomId().replaceAll('-', '')}@${PLACEHOLDER_EMAIL_DOMAIN}`
}

/** Latin letters that carry no separate accent, so dropping accents would lose them: "Søren" is "soren", not "sren". */
const PLAIN_LETTERS: Record<string, string> = { ø: 'o', œ: 'oe', æ: 'ae', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ħ: 'h', ı: 'i', ŋ: 'n' }

/**
 * The letters and digits of a person's name, joined: "Marie-Ève Côté" → "marieevecote" (owner,
 * 2026-12-22: "It should be based on their name, characters added if it's not unique yet."). Accents
 * dropped, short enough to take a 4-digit number. '' when the name has no Latin letter to use, or is an
 * email address: a username is public, so it never holds any part of an address.
 */
export function usernameFromName(name: string | null | undefined): string {
  if (!name || name.includes('@')) return ''
  const lower = name.toLowerCase()
  // Hermes (React Native) may lack normalize: accented letters are then dropped, not spelled plain.
  const joined = (typeof lower.normalize === 'function' ? lower.normalize('NFKD') : lower)
    .replace(/[øœæßłđðþħıŋ]/g, (letter) => PLAIN_LETTERS[letter] ?? '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, USERNAME.max - 5)
  return /[a-z]/.test(joined) ? joined : ''
}

/** Three numbers each of 2, 3 and 4 digits after `base`, the shortest first, to find a username nobody has. */
export function numberedUsernames(base: string, random: () => number = Math.random): string[] {
  return [10, 100, 1000].flatMap((least) => Array.from({ length: 3 }, () => `${base}${Math.floor(least + random() * least * 9)}`))
}

/**
 * An app's roles, from its own list. Better Auth's admin plugin stores roles as text ("user", or
 * "user,admin" for several).
 *
 *   export const { ROLES, isRole, roleOf, canOpenAdmin } = defineRoles({
 *     roles: ['user', 'editor', 'admin'], defaultRole: 'user', adminPanel: ['admin'],
 *   })
 */
export function defineRoles<const R extends readonly [string, ...string[]]>(config: {
  roles: R
  defaultRole: R[number]
  /** Roles that may open the admin panel. */
  adminPanel: readonly R[number][]
}) {
  type Role = R[number]
  const known: readonly string[] = config.roles
  const panel: readonly string[] = config.adminPanel
  const isRole = (value: unknown): value is Role => typeof value === 'string' && known.includes(value)
  const split = (stored: string | null | undefined) => (stored ?? '').split(',').map((role) => role.trim())
  return {
    ROLES: config.roles,
    DEFAULT_ROLE: config.defaultRole,
    ADMIN_PANEL_ROLES: config.adminPanel,
    isRole,
    /** The role to act on: one that may open the admin panel wins, then the first known one, else the default. */
    roleOf(stored: string | null | undefined): Role {
      const roles = split(stored).filter(isRole)
      return roles.find((role) => panel.includes(role)) ?? roles[0] ?? config.defaultRole
    },
    /** True when any stored role may open the admin panel. */
    canOpenAdmin(stored: string | null | undefined): boolean {
      return split(stored).some((role) => panel.includes(role))
    },
  }
}

/**
 * The signed-in person, as every part of the app sees them. `email` is null for an account made
 * without one (its placeholder is never shown).
 */
export type AuthUser<Role extends string = string> = {
  id: string
  username: string
  name: string
  email: string | null
  /** Whether the address was confirmed (by Google or a link); absent without an address or when the session doesn't say. */
  emailConfirmed?: boolean
  image: string | null
  role: Role
  /** When the account was created (ISO 8601), for "Member since"; absent when the session doesn't say. */
  createdAt?: string
}

/**
 * A profile picture's address at the size shown (twice that, for sharp screens), or '' when it can't
 * be shown: only https addresses. Google's addresses end with their size (`=s96-c`), so the size needed
 * is asked for instead of the large default.
 */
export function avatarSrc(image: string | null | undefined, px: number): string {
  if (!image) return ''
  try {
    const url = new URL(image)
    if (url.protocol !== 'https:') return ''
    if (url.hostname.endsWith('.googleusercontent.com')) return `${url.origin}${url.pathname.replace(/=[^/]*$/, '')}=s${px * 2}-c`
    return url.href
  } catch {
    return ''
  }
}

/** A Google account's picture: https, on Google's own host, at most 2,000 characters. */
export function isGooglePicture(image: unknown): image is string {
  if (typeof image !== 'string' || image.length > 2000) return false
  try {
    const { protocol, hostname, port, username, password } = new URL(image)
    return protocol === 'https:' && hostname.endsWith('.googleusercontent.com') && !port && !username && !password
  } catch {
    return false
  }
}

/** Up to two letters for an avatar without a picture: "Maria Lopez" or "maria_lopez" → "ML". */
export function avatarInitials(user: { name: string; username: string }): string {
  const words = (user.name.trim() || user.username)
    .replace(/[_.-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]]
  return letters
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('')
    .toUpperCase()
}

/**
 * Google refused to join an existing account: one with that address exists, but its address was
 * never confirmed (an email sign-up). The page says: sign in with your password first, then connect
 * Google from your account page.
 */
export const ACCOUNT_NOT_LINKED = 'ACCOUNT_NOT_LINKED'
/** Connecting Google failed: that Google account already belongs to another account here. */
export const GOOGLE_ALREADY_LINKED = 'GOOGLE_ALREADY_LINKED'
/** Google didn't confirm the address, so the account can't be joined or connected. */
export const GOOGLE_EMAIL_NOT_CONFIRMED = 'GOOGLE_EMAIL_NOT_CONFIRMED'

/** Google's `?error=` when the sign-in page should ask "An account already uses this address. Is it yours?". */
export const ADDRESS_IN_USE_ERROR = 'address_in_use'

/** A phone app that can ask that question says so with this header (kit/auth/expo sends it). */
export const ASK_ADDRESS_HEADER = 'x-ask-address'

/** What answering that question can say, besides a wrong password. */
export const ADDRESS_CODES = {
  /** Show the question (kit/auth/server's `googleAddress`), not an error. */
  inUse: 'ADDRESS_IN_USE',
  /** Nothing waits in this browser any more (10 minutes, or already answered): start again with Google. */
  expired: 'ADDRESS_QUESTION_EXPIRED',
  /** No password given, and no sign-in to that account since the question. */
  proof: 'ADDRESS_PROOF_REQUIRED',
  /** The passkey opens another account than the one that has this address. */
  otherAccount: 'ADDRESS_OTHER_ACCOUNT',
} as const

/** How recent a sign-in must be to stand in for a password: to delete an account that has none, or right after a passkey. */
export const REAUTH_MINUTES = 5

/** Why a passkey can't stand in for a forgotten password (kit/auth/server's `recentPasskey` and `newPassword`). */
export const PASSKEY_CODES = {
  /** No passkey sign-in from the last REAUTH_MINUTES in this session: sign in with the passkey again. */
  required: 'PASSKEY_SIGN_IN_REQUIRED',
  /** The passkey was added in the last 7 days, and not when the account was made. */
  tooNew: 'PASSKEY_TOO_NEW',
  /** The device didn't check the person (no fingerprint, face or PIN). */
  notChecked: 'PASSKEY_NOT_CHECKED',
} as const

/**
 * One code for the app to word, from whatever Better Auth answered: an error body
 * (`{ code, message }` from an API call or a server function's APIError), the `?error=` value of an
 * OAuth redirect (`/sign-in?error=account_not_linked`), or a code. Google's linking refusals become
 * ACCOUNT_NOT_LINKED, GOOGLE_ALREADY_LINKED and GOOGLE_EMAIL_NOT_CONFIRMED; anything else keeps its
 * own code ('' when there is none).
 */
export function authErrorCode(answer: unknown): string {
  const code = typeof answer === 'string' ? answer : answer && typeof answer === 'object' && 'code' in answer ? String(answer.code) : ''
  const message = answer && typeof answer === 'object' && 'message' in answer ? String(answer.message) : ''
  if (code === 'account_not_linked' || (code === 'OAUTH_LINK_ERROR' && message === 'account not linked')) return ACCOUNT_NOT_LINKED
  if (code === ADDRESS_IN_USE_ERROR) return ADDRESS_CODES.inUse
  if (code === 'SOCIAL_ACCOUNT_ALREADY_LINKED' || code === 'account_already_linked_to_different_user') return GOOGLE_ALREADY_LINKED
  if (code === 'LINKING_NOT_ALLOWED' || code === 'email_not_verified' || code === 'EMAIL_NOT_VERIFIED') return GOOGLE_EMAIL_NOT_CONFIRMED
  return code
}

// ---------------------------------------------------------------------------------------------
// Codes, reasons and redirects

/** Better Auth's codes for a username problem, so an app words one set of codes. */
export const USERNAME_ERROR_CODES = {
  'too-short': 'USERNAME_TOO_SHORT',
  'too-long': 'USERNAME_TOO_LONG',
  characters: 'INVALID_USERNAME',
} as const

export type UsernameErrorCode = (typeof USERNAME_ERROR_CODES)[keyof typeof USERNAME_ERROR_CODES]

/** The code for a username's problem (the one Better Auth answers with), or null when it's fine. */
export function usernameErrorCode(username: string): UsernameErrorCode | null {
  const problem = usernameProblem(username)
  return problem ? USERNAME_ERROR_CODES[problem] : null
}

/**
 * Letters and marks people use in names; no control characters, no angle brackets, and nothing that turns the text around it
 * (U+202E and the like: a name could rewrite the line it stands in).
 */
const NAME_UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069<>]/

/** Why a display name can't be used (after trimming), or null when it can. The app words the message. */
export function displayNameProblem(name: string, max = 50): 'empty' | 'too-long' | 'characters' | null {
  const trimmed = name.trim()
  if (!trimmed) return 'empty'
  // A character is one or two of JavaScript's: megabytes are never taken apart to count them.
  if (trimmed.length > max * 2 || [...trimmed].length > max) return 'too-long'
  if (NAME_UNSAFE.test(trimmed)) return 'characters'
  return null
}

/** The code for a display name's problem, or null when it's fine. */
export function displayNameErrorCode(name: string, max?: number): 'NAME_EMPTY' | 'NAME_TOO_LONG' | 'NAME_CHARACTERS' | null {
  const problem = displayNameProblem(name, max)
  return problem && ({ empty: 'NAME_EMPTY', 'too-long': 'NAME_TOO_LONG', characters: 'NAME_CHARACTERS' } as const)[problem]
}

/**
 * An allow-list of short codes read from a URL, such as why a page sends a visitor to sign in
 * (`?reason=favorite`) or what to confirm afterwards (`#done=favorite`). Anything else is ignored, so a
 * link can never make the page say words it doesn't have.
 *
 *   export const { REASONS, reasonOf } = defineSignInReasons(['account', 'admin', 'favorite'])
 */
export function defineSignInReasons<const R extends readonly [string, ...string[]]>(reasons: R) {
  type Reason = R[number]
  return {
    REASONS: reasons,
    reasonOf(value: unknown): Reason | undefined {
      return reasons.find((reason) => reason === value)
    },
  }
}

/**
 * Control characters (browsers drop tab, CR and LF from URLs, so "/\t/evil.example" becomes
 * "//evil.example") and backslashes (read as "/").
 */
const REDIRECT_UNSAFE = /[\u0000-\u001f\u007f\\]/

/**
 * True for a path on this site that is safe to send a visitor to after sign-in: it starts with one
 * "/", has no control characters or backslashes (also once percent-decoded), and still resolves to
 * this site. At most 500 characters.
 */
export function isSafeRedirectPath(path: string): boolean {
  if (path.length > 500 || !path.startsWith('/') || path.startsWith('//') || REDIRECT_UNSAFE.test(path)) return false
  let decoded: string
  try {
    decoded = decodeURIComponent(path)
  } catch {
    return false
  }
  if (REDIRECT_UNSAFE.test(decoded) || decoded.startsWith('//')) return false
  const base = 'https://this-site.invalid'
  return new URL(path, base).origin === base
}

/** The value when it's a safe path on this site ({@link isSafeRedirectPath}), else undefined. */
export function safeRedirect(value: unknown): string | undefined {
  return typeof value === 'string' && isSafeRedirectPath(value) ? value : undefined
}

// ---------------------------------------------------------------------------------------------
// Changing a username

/**
 * Usernames nobody can take, at sign-up or later: words people read as the site speaking
 * ("admin", "support"…). An app adds its own (its name, its brand) through `usernameChanges.reserved`.
 * Compared by {@link usernameLookalike}, so "adm1n" and "a.d.m.i.n" are refused too.
 */
export const RESERVED_USERNAMES = [
  'admin',
  'administrator',
  'root',
  'system',
  'sysadmin',
  'superuser',
  'moderator',
  'mod',
  'staff',
  'support',
  'help',
  'helpdesk',
  'security',
  'abuse',
  'official',
  'team',
  'owner',
  'billing',
  'payments',
  'account',
  'accounts',
  'api',
  'auth',
  'login',
  'signin',
  'signup',
  'register',
  'settings',
  'null',
  'undefined',
  'anonymous',
  'everyone',
  'jgb',
  'jgbsolutions',
  'jgb.solutions',
] as const

/**
 * What a username looks like to a reader, to catch impersonation: lower case, without dots and
 * underscores, and with the characters people mistake for each other made the same (0→o, 1/i→l,
 * 5→s, "rn"→"m", "vv"→"w"). "Adm1n", "a_dmin" and "admin" give the same key. Usernames are ASCII
 * only ({@link USERNAME}), so Unicode look-alikes ("аdmin" with a Cyrillic а) never get this far.
 */
export function usernameLookalike(username: string): string {
  return username
    .toLowerCase()
    .replace(/[._]/g, '')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/0/g, 'o')
    .replace(/[1i]/g, 'l')
    .replace(/5/g, 's')
}

/** True when the username reads like a reserved one (the kit's list and the app's `extra`). */
export function isReservedUsername(username: string, extra: readonly string[] = []): boolean {
  const key = usernameLookalike(username)
  return [...RESERVED_USERNAMES, ...extra].some((name) => usernameLookalike(name) === key)
}

/** Codes a username change can answer with, besides Better Auth's own (USERNAME_IS_ALREADY_TAKEN…). */
export const USERNAME_CHANGE_CODES = {
  /** The last change was under `changeEveryDays` ago; `usernameStatus().nextChangeAt` says when. */
  changedRecently: 'USERNAME_CHANGED_RECENTLY',
  /** The app hasn't turned username changes on (`usernameChanges` in standardAuthOptions). */
  off: 'USERNAME_IS_IMMUTABLE',
  /** A display username that isn't the username in another case. */
  displayMismatch: 'INVALID_DISPLAY_USERNAME',
} as const

/**
 * What the live check shows while someone types a new username, from the same rules the server uses:
 * a problem with the name itself (answered without asking the server), or `check` (ask the server
 * whether it's free). `same` when it is already theirs.
 */
export function usernameDraft(
  draft: string,
  current: string,
): { state: 'same' } | { state: 'invalid'; problem: 'too-short' | 'too-long' | 'characters' } | { state: 'check'; username: string } {
  const username = draft.trim().toLowerCase()
  if (username === current.toLowerCase()) return { state: 'same' }
  const problem = usernameProblem(username)
  return problem ? { state: 'invalid', problem } : { state: 'check', username }
}
