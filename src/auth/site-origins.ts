/**
 * Better Auth trusts every host in `allowedHosts` as an origin too. `trustedBaseUrl` lists the local ones, for development and browser
 * tests, so a live site also trusted whatever page runs on the visitor's own computer. Now they count only when the request itself came
 * to a local address: a browser sets that address, and a page can't change it. Nothing to set in the app, and what an app lists itself in
 * `trustedOrigins` stays (`capacitor://localhost`, its own scheme).
 */
import type { BetterAuthPlugin } from 'better-auth'

export const LOCAL_HOSTS = ['localhost:*', '127.0.0.1:*'] as const

const origins: ReadonlySet<string> = new Set(LOCAL_HOSTS.flatMap((host) => [`http://${host}`, `https://${host}`]))
const names: ReadonlySet<string> = new Set(LOCAL_HOSTS.map((host) => host.slice(0, -2)))

export function siteOriginsOnly() {
  return {
    id: 'site-origins-only',
    async onRequest(_request, ctx) {
      // `ctx` is this request's own copy, with the address it came to when that is an allowed one, and the site's otherwise
      if (!names.has(new URL(ctx.baseURL).hostname)) ctx.trustedOrigins = ctx.trustedOrigins.filter((origin) => !origins.has(origin))
    },
  } satisfies BetterAuthPlugin
}
