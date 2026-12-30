/**
 * Errors of an oRPC server, logged without anything people gave it.
 *
 * An answer that fails its procedure's `.output` check throws an error that holds the whole answer (`cause.invalidData`), and whoever prints
 * that error prints the answer. Two interceptors, for both ways into a router:
 *
 *   new RPCHandler(router, { interceptors: [logFaults()], clientInterceptors: [withoutAnswer] })
 *   createRouterClient(router, { interceptors: [withoutAnswer] })
 *
 * Needs `@orpc/server` (an optional peer dependency of the kit).
 */
import { ORPCError } from '@orpc/server'
import { forTheLog, placesOf, placesText } from './log'

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null

/** The API's errors that are part of normal use (bad input, missing data…), not worth logging. */
const EXPECTED: ReadonlySet<string> = new Set(['BAD_REQUEST', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'TOO_MANY_REQUESTS'])

/** Whether an error is an answer the caller has to act on, not a fault to look into. */
export const isExpected = (error: unknown): boolean => error instanceof ORPCError && EXPECTED.has(error.code)

type LogOptions = {
  /** Where to write. `console.error` when left out. */
  log?: (line: string) => void
  /** The errors not to log. {@link isExpected} when left out. */
  expected?: (error: unknown) => boolean
}

/** For a handler's `interceptors`: writes each unexpected error as {@link forTheLog} tells it, and throws it on. */
export function logFaults({ log = console.error, expected = isExpected }: LogOptions = {}) {
  return async <T>({ next }: { next: () => PromiseLike<T> }): Promise<T> => {
    try {
      return await next()
    } catch (error) {
      if (!expected(error)) log(`API call failed: ${forTheLog(error)}`)
      throw error
    }
  }
}

/** A schema's own description of itself, for those that have one (Standard JSON Schema, which Zod has), as what goes into it. */
function described(schema: unknown): unknown {
  const standard = isRecord(schema) || typeof schema === 'function' ? Reflect.get(schema, '~standard') : null
  const json = isRecord(standard) ? standard.jsonSchema : null
  if (!isRecord(json) || typeof json.input !== 'function') return null
  try {
    return json.input({ target: 'draft-2020-12', libraryOptions: { unrepresentable: 'any' } })
  } catch {
    return null
  }
}

/** Whether that step of a place is a field the schema names or a place in a list, and not a key somebody made. */
function namedBy(root: unknown) {
  const open = (node: unknown, deep = 0): Readonly<Record<string, unknown>>[] => {
    if (!isRecord(node) || deep > 20) return []
    const ref = typeof node.$ref === 'string' ? node.$ref.split('/').slice(1) : null
    const target = ref?.reduce<unknown>((at, step) => (isRecord(at) ? at[step.replaceAll('~1', '/').replaceAll('~0', '~')] : null), root)
    const others = [node.anyOf, node.oneOf, node.allOf].flatMap((some) => (Array.isArray(some) ? some : []))
    return [node, ...[target, ...others].flatMap((other) => open(other, deep + 1))]
  }
  const field = (node: Readonly<Record<string, unknown>>, step: string): unknown =>
    isRecord(node.properties) && Object.hasOwn(node.properties, step) ? node.properties[step] : undefined
  return (place: readonly unknown[], at: number): boolean => {
    let nodes = open(root)
    for (const step of place.slice(0, at))
      nodes = nodes
        .flatMap((node) => {
          if (typeof step === 'number') return [node.items, ...(Array.isArray(node.prefixItems) ? node.prefixItems : [])]
          return typeof step === 'string' ? [field(node, step) ?? node.additionalProperties] : []
        })
        .flatMap((node) => open(node))
    const step = place[at]
    if (typeof step === 'number') return nodes.some((node) => node.items !== undefined || Array.isArray(node.prefixItems))
    return typeof step === 'string' && nodes.some((node) => field(node, step) !== undefined)
  }
}

type Call<T> = { path: readonly string[]; procedure: unknown; next: () => PromiseLike<T> }

/**
 * For a handler's `clientInterceptors` and a router client's `interceptors`: an answer that failed its own check becomes an error that says
 * which procedure and where in the answer (`items.0.email`), and no longer holds it. The caller hears the same as before.
 */
export async function withoutAnswer<T>({ path, procedure, next }: Call<T>): Promise<T> {
  try {
    return await next()
  } catch (error) {
    if (!(error instanceof ORPCError) || error.code !== 'INTERNAL_SERVER_ERROR') throw error
    const places = placesOf(error.cause)
    if (!places || !isRecord(error.cause) || !('invalidData' in error.cause)) throw error
    const inside = isRecord(procedure) ? procedure['~orpc'] : null
    const schemas = isRecord(inside) && Array.isArray(inside.outputSchemas) ? inside.outputSchemas : []
    const names = schemas.map((schema) => namedBy(described(schema)))
    const where = placesText(places, (place, at) => names.some((named) => named(place, at)))
    // Not the error itself as the cause: it holds the answer
    const cause = new Error(`${path.join('.') || 'a procedure'} gave an answer its contract refuses, at: ${where}`)
    throw new ORPCError('INTERNAL_SERVER_ERROR', { message: error.message, cause })
  }
}
