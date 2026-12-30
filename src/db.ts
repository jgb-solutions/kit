/**
 * Drizzle on SQLite (Cloudflare D1, `bun:sqlite`), without the values of a query in its errors.
 *
 * When a query fails, Drizzle's error lists the values it was asked with in its message, and SQLite repeats some of them in its reason.
 * Whoever logs that error, sends it to an error tracker or answers with it passes them on. Wrap the handle once, where it is made:
 *
 *   import { withoutValues } from '@jgb-solutions/kit/db'
 *   export const getDb = () => withoutValues(drizzle(env.DB, { schema }))
 *
 * On D1 the error is then a {@link FailedQuery}: the SQL, and D1's own error as `cause`. On `bun:sqlite` it stays SQLite's own, with its
 * class and code. What it can't see: values written into the SQL itself (`sql.raw`), one the database changed before it repeated it, and
 * what an app's own column type throws.
 */
import { FailedQuery, plainError } from './db/plain'

export { FailedQuery }

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
type Fn = (...args: unknown[]) => unknown
const isFunction = (value: unknown): value is Fn => typeof value === 'function'

function moved(what: string): Error {
  return new Error(`withoutValues: this Drizzle keeps ${what} elsewhere. It knows drizzle-orm 0.45 on D1 and bun:sqlite.`)
}

/** Every way Drizzle runs a prepared query. */
const WAYS = ['run', 'all', 'get', 'values'] as const

/** The sessions that are done: a handle can be wrapped twice. */
const done = new WeakSet<object>()

/** `ask`, whose errors come without `values`, whether they come at once or later. */
function guarded(ask: () => unknown, values: () => readonly unknown[]): unknown {
  const fail = (error: unknown): never => {
    throw plainError(error, values())
  }
  try {
    const answer = ask()
    return answer instanceof Promise ? answer.catch(fail) : answer
  } catch (error) {
    return fail(error)
  }
}

const paramsOf = (query: unknown): unknown[] => {
  const params: unknown = isObject(query) ? Reflect.get(query, 'params') : undefined
  return Array.isArray(params) ? params : []
}

function guardQuery(prepared: unknown, query: unknown): unknown {
  if (!isObject(prepared)) throw moved('its prepared queries')
  for (const way of WAYS) {
    const real: unknown = Reflect.get(prepared, way)
    if (!isFunction(real)) throw moved(`"${way}" of a query`)
    // What fills a prepared query's placeholders comes with the call
    const call: Fn = (...given) =>
      guarded(
        () => Reflect.apply(real, prepared, given),
        () => [...paramsOf(query), ...given.flatMap((one): unknown[] => (isObject(one) ? Object.values(one) : []))],
      )
    Reflect.set(prepared, way, call)
  }
  return prepared
}

/** The values of a batch's queries, which are asked together. */
function valuesOfBatch(queries: unknown): unknown[] {
  if (!Array.isArray(queries)) return []
  return queries.flatMap((query: unknown) => {
    const prepare: unknown = isObject(query) ? Reflect.get(query, '_prepare') : undefined
    try {
      const prepared: unknown = isFunction(prepare) ? Reflect.apply(prepare, query, []) : undefined
      return isObject(prepared) ? paramsOf(Reflect.get(prepared, 'query')) : []
    } catch {
      return [] // It can't even be made: the batch was never asked
    }
  })
}

/**
 * The same Drizzle handle, whose failed queries never say their values. Every query goes through it: Better Auth's, relational ones, those
 * of a transaction and of a batch. It uses Drizzle's insides, so it throws when a new version moves them, before any query.
 */
export function withoutValues<T extends object>(db: T): T {
  const session: unknown = Reflect.get(db, 'session')
  if (!isObject(session)) throw moved('its session')
  if (done.has(session)) return db
  const prepare: unknown = Reflect.get(session, 'prepareQuery')
  if (!isFunction(prepare)) throw moved('the making of its queries')
  const make: Fn = (...asked) =>
    guardQuery(
      guarded(
        () => Reflect.apply(prepare, session, asked),
        () => paramsOf(asked[0]),
      ),
      asked[0],
    )
  // Made and not run: enough to see that everything is where it was
  make({ sql: 'select 1', params: [] }, undefined, 'all', false)
  Reflect.set(session, 'prepareQuery', make)
  const batch: unknown = Reflect.get(session, 'batch')
  if (isFunction(batch)) {
    const together: Fn = (...given) =>
      guarded(
        () => Reflect.apply(batch, session, given),
        () => valuesOfBatch(given[0]),
      )
    Reflect.set(session, 'batch', together)
  }
  done.add(session)
  return db
}
