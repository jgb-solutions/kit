import { drizzleQuery, plainMessage, reasonWithout } from '../db/plain'

/**
 * A failed call to the store or the database, for the log: its name, code and message, and those of what caused it. Not the error itself:
 * a client may hang the command on it, with the login's password or a visitor's address inside. A failed query's values are left out;
 * any other message is passed on as it came.
 */
export function why(error: unknown): string {
  if (!(error instanceof Error)) return part(error)
  const values = drizzleQuery(error)?.params ?? []
  return error.cause === undefined ? part(error) : `${part(error)}, because of ${part(error.cause, values)}`
}

function part(error: unknown, values: readonly unknown[] = []): string {
  const without = (message: string) => (values.length > 0 ? reasonWithout(message, values) : message)
  if (typeof error === 'string') return without(error)
  if (typeof error !== 'object' || error === null) return `a thrown ${error === null ? 'null' : typeof error}`
  const text = (value: unknown, otherwise: string) => (typeof value === 'string' && value ? value : otherwise)
  const name = text('name' in error && error.name, 'an error')
  const code = text('code' in error && error.code, '')
  return `${name}${code && ` (${code})`}: ${without(plainMessage(error)) || 'no message'}`
}
