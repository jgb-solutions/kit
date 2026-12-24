/**
 * People who get their username from their Google name and sign up at the same moment. All of them see the name free, and the database
 * lets one through (`user.username` is unique). The others start again with another name, where their sign-up used to fail.
 */
import type { AuthContext, BetterAuthPlugin } from 'better-auth'
import { Effect } from 'effect'
import { settle } from './run'

type Adapter = AuthContext['adapter']

/** On a new account's data: we gave it its username, so another one will do. The database never sees it. */
const GIVEN = Symbol('username given')

/**
 * The username we choose for a new account, as its data. Not marked at an email sign-up without a username: that form sent twice at
 * once made one account, and would make two.
 */
export const givenUsername = (username: string, path: string | undefined) => ({
  username,
  displayUsername: username,
  ...(path === '/sign-up/email' ? {} : { [GIVEN]: true }),
})

/** With each try fewer people want the same name: a hundred at the same moment need three or four. */
const TRIES = 6

/** `isTaken`: whether an account has this username by now. */
export function sameNameAtOnce(isTaken: (username: string) => Promise<boolean>) {
  return {
    id: 'same-name-at-once',
    init({ adapter }) {
      const { transaction } = adapter
      /**
       * A sign-up is one transaction. After a failed insert some databases refuse the rest of it, so all of it runs again: Better Auth
       * does nothing in it before the insert. What an app adds before it, in its own hook, has to be safe to repeat.
       */
      const signUp = <R>(work: Parameters<typeof transaction<R>>[0]) =>
        Effect.gen(function* () {
          for (let tries = TRIES; ; tries--) {
            /** The username we gave to an account that the database then refused, in this try. */
            const refused: { username: string | null } = { username: null }
            const watch = (each: Parameters<typeof work>[0]): Parameters<typeof work>[0] => ({
              ...each,
              async create(input) {
                const username: unknown = Reflect.get(input.data, 'username')
                if (input.model !== 'user' || !Reflect.get(input.data, GIVEN) || typeof username !== 'string') return each.create(input)
                try {
                  return await each.create(input)
                } catch (error) {
                  refused.username = username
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
            const { username } = refused
            if (username === null || tries === 1) return yield* Effect.die(done.error)
            // Not taken: another reason, such as the address being in use or a broken database
            const taken = yield* Effect.tryPromise(async () => isTaken(username)).pipe(Effect.catch(() => Effect.succeed(false)))
            if (!taken) return yield* Effect.die(done.error)
          }
        })
      const again: Adapter['transaction'] = (work) => settle(signUp(work))
      // In place: Better Auth knows its adapter by the object
      adapter.transaction = again
    },
  } satisfies BetterAuthPlugin
}
