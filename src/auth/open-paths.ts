/**
 * Which of Better Auth's addresses the site answers under /api/auth. Everything else is a 404: the library and its
 * plugins come with dozens more, and an update can add some. Pages reach the rest through the app's own server code
 * (kit/auth/server, `auth.api`), which this doesn't touch.
 */
import type { BetterAuthPlugin } from 'better-auth'

export const OPEN_AUTH_PATHS = [
  // The phone app (kit/auth/expo), in every version released so far. It holds a token, not the site's cookie.
  '/sign-in/username',
  '/sign-in/email',
  '/sign-in/social',
  '/sign-up/email',
  '/sign-out',
  '/google/nonce',
  '/link-social',
  '/list-accounts',
  // Passkeys, in the browser and in the app: the device talks to these.
  '/passkey/generate-register-options',
  '/passkey/verify-registration',
  '/passkey/generate-authenticate-options',
  '/passkey/verify-authentication',
  // Google sends people back here; when that fails with nowhere to go, Better Auth shows its own page.
  '/callback/google',
  '/error',
] as const

/** The answers to "Is it yours?", for a phone app: open only with `askAddressOwner: { phone: true }`. A website answers through its own server code. */
export const ADDRESS_QUESTION_PATHS = ['/google-address', '/google-address/connect', '/google-address/new'] as const

/** Better Auth's own groups of addresses: what follows is a word of theirs, never somebody's. */
const GROUPS = ['sign-in', 'sign-up', 'passkey', 'admin', 'google']
/** A path as it may be logged: its first word, and the second in a group. Anything else could be a token or a name. */
const shape = (path: string) => {
  const [first = '', ...rest] = path.split('/').slice(1, 4)
  const word = (part: string) => (/^[a-z-]{0,40}$/.test(part) ? part : ':other')
  return ['', word(first), ...rest.map((part, i) => (i === 0 && GROUPS.includes(first) ? word(part) : ':other'))].join('/')
}
/** Scanners try many addresses: this many different ones are logged by a server, once each. */
const LOGGED = 50

export function onlyOpenPaths(extra: readonly string[] = []) {
  const open = new Set<string>([...OPEN_AUTH_PATHS, ...extra])
  const logged = new Set<string>()
  return {
    id: 'only-open-paths',
    async onRequest(request, ctx) {
      const base = new URL(ctx.baseURL).pathname.replace(/\/+$/, '')
      const { pathname } = new URL(request.url)
      // As it is written, or not at all: another spelling of an open address is closed too.
      if (pathname.startsWith(`${base}/`) && open.has(pathname.slice(base.length))) return
      // So that one we missed shows up: which address, and nothing about who asked.
      const refused = shape(pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname)
      if (logged.size < LOGGED && !logged.has(refused)) {
        logged.add(refused)
        ctx.logger.warn(`auth: closed address asked for: ${request.method} ${refused} (openPaths in standardAuthOptions opens one)`)
      }
      return { response: new Response('Not Found', { status: 404 }) }
    },
  } satisfies BetterAuthPlugin
}
