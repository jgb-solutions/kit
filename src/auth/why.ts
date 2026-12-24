/**
 * A failed call to the store, for the log: its name, code and message, and those of what caused it. Not the error itself: a client
 * may hang the command on it, with the login's password or a visitor's address inside. The message is passed on as it came.
 */
export function why(error: unknown): string {
  if (!(error instanceof Error)) return part(error)
  return error.cause === undefined ? part(error) : `${part(error)}, because of ${part(error.cause)}`
}

function part(error: unknown): string {
  if (typeof error === 'string') return error
  if (typeof error !== 'object' || error === null) return `a thrown ${error === null ? 'null' : typeof error}`
  const text = (value: unknown, otherwise: string) => (typeof value === 'string' && value ? value : otherwise)
  const name = text('name' in error && error.name, 'an error')
  const code = text('code' in error && error.code, '')
  return `${name}${code && ` (${code})`}: ${text('message' in error && error.message, 'no message')}`
}
