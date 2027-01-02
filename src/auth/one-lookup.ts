import type { DBAdapterInstance } from 'better-auth'

const READS = new Set(['findMany', 'count'])

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** What asks who is signed in: one session by its token, with its account. Null for any other question. */
function sessionAsked(question: unknown): string | null {
  if (!isRecord(question) || question.model !== 'session' || !Array.isArray(question.where) || question.where.length !== 1) return null
  const [where]: unknown[] = question.where
  if (!isRecord(where) || where.field !== 'token' || typeof where.value !== 'string') return null
  return JSON.stringify([where, question.join ?? null, question.select ?? null])
}

/**
 * One page asks several times who is signed in, and Better Auth asks the database each time. This asks once for a request and
 * shares the answer inside it. The answers hang on the Request object itself: another request, by the same person or by
 * someone else, never sees them, and they are gone with it. Any write through Better Auth (signing out, a new name, a role,
 * a suspension) forgets them, before and after, so what follows in the same request asks again. Without a request, nothing is
 * shared. A write to sessions or users that goes around Better Auth isn't seen here: make none in the middle of a request.
 * For a request that stays open and asks again later (a stream, a WebSocket), `requestNow` gives null: it would never see a change
 * that another request made.
 *
 *   database: oneLookup(drizzleAdapter(db, { provider: 'sqlite', schema }), () => requestNow())
 *
 * The adapter's own methods are replaced, and the object stays the same one: Better Auth finds its schema check by it.
 */
export function oneLookup(make: DBAdapterInstance, requestNow: () => object | null): DBAdapterInstance {
  const answers = new WeakMap<object, Map<string, Promise<unknown>>>()
  const done = new WeakSet<object>()
  const forget = () => {
    const request = requestNow()
    if (request) answers.delete(request)
  }

  function shared<Adapter extends object>(adapter: Adapter): Adapter {
    if (done.has(adapter)) return adapter
    done.add(adapter)
    for (const name of Object.keys(adapter)) {
      const method: unknown = Reflect.get(adapter, name)
      if (typeof method !== 'function' || READS.has(name)) continue
      const run = async (args: unknown[]): Promise<unknown> => Reflect.apply(method, adapter, args)

      if (name === 'findOne') {
        Reflect.set(adapter, name, async (...args: unknown[]) => {
          const asked = sessionAsked(args[0])
          const request = asked && requestNow()
          if (!asked || !request) return run(args)
          const known = answers.get(request) ?? new Map<string, Promise<unknown>>()
          answers.set(request, known)
          const answer = known.get(asked) ?? run(args)
          known.set(asked, answer)
          // A failed question is asked again. Each asker gets a copy: what one does to it is not the next one's
          answer.catch(() => known.get(asked) === answer && known.delete(asked))
          return structuredClone(await answer)
        })
        continue
      }

      Reflect.set(adapter, name, async (...args: unknown[]) => {
        const [work, ...rest] = args
        // What happens inside a transaction goes through here too
        const inside = name === 'transaction' && typeof work === 'function'
        const given = inside ? [(trx: object): unknown => Reflect.apply(work, undefined, [shared(trx)]), ...rest] : args
        forget()
        try {
          return await run(given)
        } finally {
          forget()
        }
      })
    }
    return adapter
  }

  return (options) => shared(make(options))
}
