import type { AuthContext } from 'better-auth'
import { Clock, Effect } from 'effect'

/** A held username: `userId` left it at `changedAt`; nobody else may take it before `until`. */
export type UsernameHold = { id: string; username: string; userId: string; changedAt: Date; until: Date }

export const HOLD = 'usernameHold'

/** Better Auth's adapter, or a transaction of it. */
type Adapter = Pick<AuthContext['adapter'], 'findMany'>

/** Usernames another account holds right now, of these (lower case). */
export const heldByOthers = Effect.fnUntraced(function* (adapter: Adapter, usernames: readonly string[], exceptUserId: string | null) {
  if (usernames.length === 0) return new Set<string>()
  const now = new Date(yield* Clock.currentTimeMillis)
  const rows = yield* Effect.promise(() =>
    adapter.findMany<UsernameHold>({
      model: HOLD,
      where: [
        { field: 'username', operator: 'in', value: [...usernames] },
        { field: 'until', operator: 'gt', value: now },
      ],
    }),
  )
  return new Set(rows.filter((row) => row.userId !== exceptUserId).map((row) => row.username))
})
