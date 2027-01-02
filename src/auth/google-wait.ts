/**
 * Better Auth asks Google for a person's tokens and for its signing keys without a time limit: a Google that accepts the call and never
 * answers kept that person waiting for as long as the server allowed. Each question now has ten seconds, and then counts as failed. The
 * website is sent back with the error any failed sign-in has (`invalid_code`), a phone app gets INVALID_TOKEN, and both can try again.
 *
 * Better Auth has no setting for it, and its calls take no signal: the call itself is left alone, and nobody waits for it.
 */
import type { BetterAuthPlugin } from 'better-auth'
import { Effect } from 'effect'
import { settle } from './run'

const WAIT = '10 seconds'

const inTime = <A>(ask: () => Promise<A> | A): Promise<A> =>
  settle(
    Effect.promise(async () => ask()).pipe(
      Effect.timeoutOrElse({ duration: WAIT, orElse: () => Effect.die(new Error('Google did not answer in time')) }),
    ),
  )

export function googleInTime() {
  return {
    id: 'google-in-time',
    init(ctx) {
      const google = ctx.socialProviders.find(({ id }) => id === 'google')
      if (!google) return
      const { validateAuthorizationCode, refreshAccessToken, idToken } = google
      google.validateAuthorizationCode = (data) => inTime(() => validateAuthorizationCode(data))
      if (refreshAccessToken) google.refreshAccessToken = (...given) => inTime(() => refreshAccessToken(...given))
      if (idToken && 'jwks' in idToken) {
        const { jwks } = idToken
        google.idToken = { ...idToken, jwks: (...given) => inTime(() => jwks(...given)) }
      }
    },
  } satisfies BetterAuthPlugin
}
