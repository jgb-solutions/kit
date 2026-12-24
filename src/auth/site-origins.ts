/**
 * Better Auth trusts every host in `allowedHosts` as an origin too. `trustedBaseUrl` lists the local ones, for development and browser
 * tests, so a live site also trusted whatever page runs on the visitor's own computer. Now local origins count only when the request
 * itself came to a local address: a browser sets that address, and a page can't change it. Nothing to set in the app.
 */
import type { BetterAuthPlugin } from 'better-auth'

const LOCAL = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/i
/** The host in an address or a pattern of one (`http://localhost:*`), which `URL` can't read. */
const hostOf = (origin: string) => /^[a-z][a-z\d+.-]*:\/\/(\[[^\]]*\]|[^/:?#]*)/i.exec(origin)?.[1] ?? ''
const isLocal = (origin: string) => LOCAL.test(hostOf(origin))

export function siteOriginsOnly() {
  return {
    id: 'site-origins-only',
    async onRequest(_request, ctx) {
      // `ctx` is this request's own copy, with the address it came to when that is an allowed one, and the site's otherwise
      if (!isLocal(ctx.baseURL)) ctx.trustedOrigins = ctx.trustedOrigins.filter((origin) => !isLocal(origin))
    },
  } satisfies BetterAuthPlugin
}
