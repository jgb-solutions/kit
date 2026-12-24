/**
 * People who get their username from their Google name and sign up at the same moment. All of them see the name free, and the database
 * lets one through (`user.username` is unique). The others start again with another name, where their sign-up used to fail.
 */
import type { AuthContext, BetterAuthPlugin } from 'better-auth'
import { Effect } from 'effect'
import { settle } from './run'

type Adapter = AuthContext['adapter']
/** The username of an account the database refused, and its error. */
type Lost = { username: string; error: unknown }

/** With each try fewer people want the same name: a hundred at the same moment need three or four. */
const TRIES = 6

/** `isTaken`: whether an account has this username by now. */
export function sameNameAtOnce(isTaken: (username: string) => Promise<boolean>) {
  return {
    id: 'same-name-at-once',
    init({ adapter }) {
      const { transaction } = adapter
      /** A sign-up is one transaction. After a failed insert some databases refuse the rest of it, so all of it runs again. */
      const signUp = <R>(work: Parameters<typeof transaction<R>>[0]) =>
        Effect.gen(function* () {
          let lost: Lost | null = null
          for (let tries = TRIES; ; tries--) {
            const before: Lost | null = lost
            /** Set by an insert that failed in this try. */
            const failed: { now: Lost | null } = { now: null }
            const watch = (each: Parameters<typeof work>[0]): Parameters<typeof work>[0] => ({
              ...each,
              async create(input) {
                const username: unknown = input.model === 'user' ? Reflect.get(input.data, 'username') : null
                if (typeof username !== 'string') return each.create(input)
                // A name somebody chose stays the same: no use in trying again
                if (username === before?.username) throw before.error
                try {
                  return await each.create(input)
                } catch (error) {
                  failed.now = { username, error }
                  throw error
                }
              },
            })
            const done = yield* Effect.tryPromise({
              try: () => transaction((each) => work(watch(each))),
              catch: (error) => ({ error }),
            }).pipe(
              Effect.map((value) => ({ value })),
              Effect.catch(({ error }) => Effect.succeed({ error })),
            )
            if ('value' in done) return done.value
            lost = failed.now
            if (!lost || tries === 1) return yield* Effect.die(done.error)
            const { username } = lost
            const taken = yield* Effect.tryPromise(() => isTaken(username)).pipe(Effect.catch(() => Effect.succeed(false)))
            // Another reason, such as the address being in use or a broken database
            if (!taken) return yield* Effect.die(done.error)
          }
        })
      const again: Adapter['transaction'] = (work) => settle(signUp(work))
      // In place: Better Auth knows its adapter by the object
      adapter.transaction = again
    },
  } satisfies BetterAuthPlugin
}
