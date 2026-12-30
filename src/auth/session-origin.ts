/**
 * Better Auth saves with each session the internet address and the browser it was made from. No screen of the kit shows them, so they
 * aren't kept. Limits still read the address from the request itself. A plugin, so an app's own `databaseHooks` can't replace it.
 */
import type { BetterAuthPlugin } from 'better-auth'

const nowhere = { ipAddress: null, userAgent: null }

export function noSessionOrigin() {
  return {
    id: 'no-session-origin',
    init: () => ({
      options: { databaseHooks: { session: { create: { before: async (session) => ({ data: { ...session, ...nowhere } }) } } } },
    }),
  } satisfies BetterAuthPlugin
}
