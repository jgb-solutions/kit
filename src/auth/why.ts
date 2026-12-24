/**
 * A failed call to the store, for the log: its name, code and message. Not the error itself: a client may hang the command on it,
 * with the login's password or a visitor's address inside.
 */
export function why(error: unknown): string {
  if (!(error instanceof Error)) return 'an error without a message'
  const code = 'code' in error && typeof error.code === 'string' ? ` (${error.code})` : ''
  return `${error.name}${code}: ${error.message}`
}
