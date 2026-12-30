/** What a database's error may say: which query and why, never the values it was asked with. */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const messageOf = (error: object) => ('message' in error && typeof error.message === 'string' ? error.message : '')

/** Shorter ones are words of any sentence. */
const SHORTEST = 3

/** The values as they would be read in a text, the longest first. */
function textsOf(values: readonly unknown[]): string[] {
  const texts = values.flatMap((value) => {
    if (typeof value === 'string') return [value]
    return (typeof value === 'number' || typeof value === 'bigint') && String(value).length > SHORTEST ? [String(value)] : []
  })
  return [...new Set(texts)].filter((text) => text.trim() !== '').sort((a, b) => b.length - a.length)
}

/** SQLite's words for a broken constraint, whole: they name columns or a rule of the schema, never a value, and apps read them. */
const CONSTRAINT =
  /^(D1_ERROR: )?(UNIQUE|NOT NULL|CHECK|FOREIGN KEY|PRIMARY KEY) constraint failed(: [\w., "'()]+)?(: SQLITE_\w+)?( \(.*\))?$/

/** A longer reason isn't read: it is mostly a value, and the expressions below would take minutes over it. */
const LONGEST = 5000
const TOO_LONG = 'a reason too long to repeat'

/** A database's reason without the values, whole or the part of one it stopped at. */
export function reasonWithout(reason: string, values: readonly unknown[]): string {
  if (reason.length <= LONGEST && CONSTRAINT.test(reason)) return reason
  const texts = textsOf(values)
  if (texts.length === 0) return reason.length <= LONGEST ? reason : TOO_LONG
  const isPart = (piece: string) => piece.trim() !== '' && texts.some((text) => text.toLowerCase().includes(piece.toLowerCase()))
  let said = reason
  for (const text of texts) if (text.length >= SHORTEST) said = said.replaceAll(text, '…')
  if (said.length > LONGEST) return TOO_LONG
  said = said.replace(/"([^"]*)"|'([^']*)'|\[([^\]]*)\]/g, (quoted, ...pieces: unknown[]) => {
    const piece = pieces.slice(0, 3).find((one) => typeof one === 'string')
    return typeof piece === 'string' && isPart(piece) ? `${quoted[0]}…${quoted.at(-1)}` : quoted
  })
  // "no such column: …", with what D1 adds after it
  return said
    .split(': ')
    .map((part) => {
      const [, piece = '', offset = ''] = /^([^]*?)( at offset \d+)?$/.exec(part) ?? []
      return isPart(piece) ? `…${offset}` : part
    })
    .join(': ')
}

/** Drizzle's error for a query that failed. Read by its fields: an app can have a Drizzle of its own. */
export function drizzleQuery(error: unknown): { query: string; params: readonly unknown[] } | null {
  if (!isRecord(error) || typeof error.query !== 'string' || !('params' in error)) return null
  return { query: error.query, params: Array.isArray(error.params) ? error.params : [] }
}

/** An error's message for a log, without the values when it is Drizzle's. */
export function plainMessage(error: object): string {
  const failed = drizzleQuery(error)
  if (failed) return `Failed query: ${failed.query}`
  const message = messageOf(error)
  // The same one, copied without its fields
  return message.startsWith('Failed query: ') ? message.replace(/\nparams: [^]*$/, '') : message
}

/** A query that failed: its SQL, and the database's own reason as `cause`. */
export class FailedQuery extends Error {
  readonly query: string
  constructor(query: string, cause: unknown, stack = '') {
    super(`Failed query: ${query}`, { cause })
    this.name = 'FailedQuery'
    this.query = query
    this.stack = `${this.name}: ${this.message}${stack}`
  }
}

/** Set, or taken off when it can't be. */
function put(on: object, name: string, value: unknown): void {
  if (!Reflect.set(on, name, value)) Reflect.deleteProperty(on, name)
}

/** The database's own error without the values: the same one, as apps look at its class and its code. */
function clean(error: unknown, values: readonly unknown[], deep = 5): unknown {
  if (typeof error === 'string') return reasonWithout(error, values)
  if (!(error instanceof Error) || deep === 0) return new Error('the database gave no reason')
  const { message, stack } = error
  const said = reasonWithout(message, values)
  if (said !== message) {
    put(error, 'message', said)
    if (error.message !== said) return new Error(said)
    // Some engines begin the stack with the message
    if (stack !== undefined) put(error, 'stack', stack.replaceAll(message, said))
  }
  for (const name of Object.getOwnPropertyNames(error)) {
    if (name === 'message' || name === 'stack' || name === 'name' || name === 'code') continue
    const value: unknown = Reflect.get(error, name)
    if (name === 'cause') {
      if (value !== undefined) put(error, name, clean(value, values, deep - 1))
    } else if (typeof value === 'string') put(error, name, reasonWithout(value, values))
    // A list or an object can hold them anywhere
    else if (isRecord(value)) Reflect.deleteProperty(error, name)
  }
  return error
}

/** The error to throw in place of one from a query that was asked with `values`. */
export function plainError(error: unknown, values: readonly unknown[]): unknown {
  if (error instanceof FailedQuery) return error
  const failed = drizzleQuery(error)
  if (!failed || !(error instanceof Error)) return clean(error, values)
  const { message, stack = '' } = error
  const at = stack.indexOf(message)
  return new FailedQuery(
    failed.query,
    clean(error.cause, [...values, ...failed.params]),
    at < 0 ? `\n${stack}` : stack.slice(at + message.length),
  )
}
