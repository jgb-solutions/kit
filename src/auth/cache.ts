/**
 * Keeping per-person pages out of shared caches (Cloudflare's edge, a zone cache rule, a proxy):
 * CDN cache keys ignore cookies, so a signed-in page stored once would be served to the next visitor.
 * Dependency-free; runs in Bun, Workers and Node.
 *
 *   import { hasSession, privatePaths, makePrivate, sessionCookieNames } from '@jgb-solutions/kit/auth/cache'
 */

/** `cache-control` for an answer meant for one person only. */
export const PRIVATE_HEADERS = { 'cache-control': 'private, no-store' } as const

/** Headers that tell a CDN to cache, which a private answer must not carry. */
const CDN_CACHE_HEADERS = ['cdn-cache-control', 'cloudflare-cdn-cache-control', 'surrogate-control'] as const

/**
 * The cookies that mean a signed-in visitor: Better Auth's session token under `prefix` (its
 * `advanced.cookiePrefix`, `better-auth` by default) and its `__Secure-` name on https, plus `extra`
 * (by default `__session`, the cookie of Clerk and most hosted sign-in services).
 */
export function sessionCookieNames(prefix = 'better-auth', extra: readonly string[] = ['__session']): string[] {
  return [`${prefix}.session_token`, `__Secure-${prefix}.session_token`, ...extra]
}

const DEFAULT_SESSION_COOKIES = sessionCookieNames()

/** True when a Cookie header holds one of `names` (exact names, not a suffix). */
export function hasSession(cookieHeader: string | null | undefined, names: readonly string[] = DEFAULT_SESSION_COOKIES): boolean {
  if (!cookieHeader) return false
  return cookieHeader.split(';').some((part) => names.includes(part.split('=')[0]?.trim() ?? ''))
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A matcher for pages whose HTML depends on who's asking: each path and everything under it, also
 * behind a two-letter language folder (`/fr/account`) unless `localePrefix` is false.
 *
 *   const isPrivatePath = privatePaths(['admin', 'account', 'sign-in', 'sign-up'])
 *   isPrivatePath('/fr/account/passkeys') // true
 */
export function privatePaths(paths: readonly string[], options: { localePrefix?: boolean } = {}): (pathname: string) => boolean {
  const names = paths.map((path) => escape(path.replace(/^\/+|\/+$/g, ''))).filter(Boolean)
  if (names.length === 0) return () => false
  const locale = options.localePrefix === false ? '' : '(?:[a-z]{2}\\/)?'
  const pattern = new RegExp(`^\\/${locale}(?:${names.join('|')})(?:\\/|$)`)
  return (pathname) => pattern.test(pathname)
}

/** The response, marked for one person only: `private, no-store`, and no CDN caching header. */
export function makePrivate(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('cache-control', PRIVATE_HEADERS['cache-control'])
  for (const name of CDN_CACHE_HEADERS) headers.delete(name)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * The handler for Better Auth's routes (`/api/auth/*`): its answers carry sessions and cookies, so
 * every one is made private. Give it the instance (or a function that makes it on first use) and,
 * behind a proxy that ends HTTPS, a way to give the request its public address back (`asPublicRequest`).
 */
export function authRouteHandler(
  auth:
    | { handler(request: Request): Promise<Response> }
    | (() => { handler(request: Request): Promise<Response> } | Promise<{ handler(request: Request): Promise<Response> }>),
  options: { publicRequest?: (request: Request) => Request } = {},
): (request: Request) => Promise<Response> {
  return async (request) => {
    const instance = typeof auth === 'function' ? await auth() : auth
    const response = await instance.handler(options.publicRequest ? options.publicRequest(request) : request)
    return makePrivate(response)
  }
}
