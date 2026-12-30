/**
 * An error as text that may be written in a log: what went wrong, where and why, never what people gave the app.
 *
 *   import { forTheLog } from '@jgb-solutions/kit/log'
 *   console.error('page failed:', forTheLog(error))
 *
 * - **A failed query** (Drizzle, SQLite, Postgres): its SQL, the code, and the table, column and constraint. Never the values, which Drizzle
 *   lists and databases repeat in their reasons.
 * - **An answer or an input that didn't pass its check** (oRPC, Zod, ArkType): the places, never what was there. A place shows its keys only
 *   when a schema names them (kit/orpc does), as a record's own key can be somebody's address: `items.0.…`.
 *   Of the errors around one of these two only the name and code are written: they often repeat its message.
 * - **Any other error**: its name, code and message as they are, so keep values out of the messages you write. Fields an app or a client
 *   hung on an error are never written.
 */
import { drizzleQuery, plainMessage, reasonWithout } from './db/plain'

type Link = Readonly<Record<string, unknown>>

const isLink = (value: unknown): value is Link => typeof value === 'object' && value !== null
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

/** The error and what it was caused by, outermost first. */
function chain(error: unknown): Link[] {
  const links: Link[] = []
  const look = (value: unknown): void => {
    if (!isLink(value) || links.includes(value) || links.length >= 20) return
    links.push(value)
    look(value.cause)
    look(value.reason)
    list(value.errors).forEach(look)
  }
  look(error)
  return links
}

/** Effect's names for a database's failure. */
const TAGS = new Set(['DbError', 'SqlError'])
const isPostgres = (link: Link) => 'severity' in link || TAGS.has(text(link._tag))
const isSqlite = (link: Link) =>
  /^SQLITE_/.test(text(link.code)) || text(link.name) === 'SQLiteError' || /^D1_\w*ERROR/.test(text(link.message))
const isCheck = (link: Link) => placesOf(link) !== null || text(link._tag) === 'SchemaError'
const isQuery = (link: Link) => drizzleQuery(link) !== null || text(link.message).startsWith('Failed query: ')

/** Where a check failed: `items.0.email`. */
type Place = readonly unknown[]
const HIDDEN = '…'

/** The places of a failed check, for an error that has them. */
export function placesOf(error: unknown): Place[] | null {
  if (!isLink(error) || !Array.isArray(error.issues)) return null
  return error.issues.map((issue: unknown) =>
    list(isLink(issue) ? issue.path : null).map((step) => (isLink(step) && 'key' in step ? step.key : step)),
  )
}

/** Places as text, ten at most. `isField` says whether a schema names the key at that step. */
export function placesText(places: readonly Place[], isField: (place: Place, at: number) => boolean = () => false): string {
  const said = places.map((place) =>
    place
      .map((step, at) => (typeof step === 'number' || (typeof step === 'string' && isField(place, at)) ? String(step) : HIDDEN))
      .join('.'),
  )
  const all = [...new Set(said)].map((place) => place || 'the whole of it')
  return all.length > 10 ? `${all.slice(0, 10).join(', ')} and ${all.length - 10} more` : all.join(', ')
}

/** SQLite's reason. A piece of it that isn't in our SQL can be a value. */
function sqliteReason(reason: string, sql: string, values: readonly unknown[]): string {
  const said = reasonWithout(reason, values)
  const ours = (piece: string) => piece === HIDDEN || (piece !== '' && sql.includes(piece))
  return said
    .replace(/"([^"]*)"|'([^']*)'/g, (quoted, double: string | undefined, single: string | undefined) =>
      ours(double ?? single ?? '') ? quoted : `${quoted[0]}${HIDDEN}${quoted[0]}`,
    )
    .replace(
      /((?:no such column|unknown special query|malformed MATCH expression): )([^]*?)((?: at offset \d+)?(?:: SQLITE_\w+)?)$/,
      (_, before: string, piece: string, after: string) => `${before}${ours(piece) ? piece : HIDDEN}${after}`,
    )
}

/** Postgres's codes whose message holds only our names or the server's state: a missing column or table, a lost connection, a shutdown. */
const OWN_WORDS = /^(42703|42P01|08...|53...|57...)$/

function postgresReason(link: Link): string {
  const either = (...names: string[]) => names.map((name) => text(link[name])).find(Boolean)
  const op = /^[\w.:-]+$/.exec(text(link.op))?.[0]
  const known = [either('table', 'table_name'), either('column', 'column_name'), either('constraint', 'constraint_name')].filter(Boolean)
  return [op, known.length > 0 && `(${known.join(', ')})`, OWN_WORDS.test(text(link.code)) && text(link.message)].filter(Boolean).join(' ')
}

/** Which column of a row didn't match its Schema (Effect): `[0]["email"]`, and nothing of what is inside that column. */
const columnOf = (link: Link) => /^\s+at (\[\d+\](?:\["\w+"\])?)/m.exec(text(link.message))?.[1] ?? ''

/** What is known of the whole chain. `holds`: one of its errors has what people gave the app. */
type Known = { holds: boolean; inDatabase: boolean; sql: string; values: readonly unknown[] }

/** What one error of the chain may say, without its name. */
function sayingOf(link: Link, { holds, inDatabase, sql, values }: Known): string {
  if (isQuery(link)) return plainMessage(link)
  const places = placesOf(link)
  if (places) return `didn't pass its check, at: ${placesText(places)}`
  if (text(link._tag) === 'SchemaError') return inDatabase ? columnOf(link) : "didn't match its Schema"
  if (isPostgres(link)) return postgresReason(link)
  if (isSqlite(link)) return sqliteReason(text(link.message), sql, values)
  return holds ? '' : plainMessage(link)
}

/** Where it was thrown. A message can hold lines that look like these, so the stack is cut after it, and left out when it can't be. */
function framesOf(link: Link): string[] {
  const stack = text(link.stack)
  const message = text(link.message)
  const at = message ? stack.indexOf(message) : -1
  const below = at < 0 ? stack.slice(stack.search(/^\s+at /m)) : stack.slice(at + message.length)
  const lines = below.split('\n').filter((line) => line.trim())
  const plain = lines.every((line) => /^\s+at /.test(line)) && (at >= 0 || !message)
  return plain ? lines : []
}

type Told = { head: string; frames: string[] }

function tell(links: readonly Link[]): Told[] {
  const inDatabase = links.some((link) => isQuery(link) || isPostgres(link) || isSqlite(link))
  const queries = links.flatMap((link) => drizzleQuery(link) ?? [])
  const known: Known = {
    holds: inDatabase || links.some(isCheck),
    inDatabase,
    sql: links.map((link) => text(link.query)).join('\n'),
    values: queries.flatMap(({ params }) => params),
  }
  return links.map((link) => {
    const code = /^[\w.-]{1,60}$/.exec(text(link.code))?.[0]
    const name = text(link._tag) || text(link.name) || 'an error'
    const said = sayingOf(link, known)
    return { head: `${name}${code ? ` (${code})` : ''}${said && `: ${said}`}`, frames: framesOf(link) }
  })
}

const UNREADABLE = 'an error that could not be read'

/** Any error as text for the log, over several lines: each error of the chain, and where it was thrown. Never throws. */
export function forTheLog(error: unknown): string {
  if (typeof error === 'string') return error
  try {
    const links = chain(error)
    if (links.length === 0) return `a thrown ${error === null ? 'null' : typeof error}`
    return tell(links)
      .map(({ head, frames }, at) => [at === 0 ? head : `because of ${head}`, ...frames].join('\n'))
      .join('\n')
  } catch {
    return UNREADABLE
  }
}

/**
 * The error to give an error tracker: itself, or for one that holds what people gave the app (a failed query, a failed check), a new one that
 * says what {@link forTheLog} does, with the place where the first was thrown.
 */
export function safeError(error: unknown): unknown {
  try {
    const links = chain(error)
    if (!links.some((link) => isQuery(link) || isPostgres(link) || isSqlite(link) || isCheck(link))) return error
    const told = tell(links)
    const safe = new Error(told.map(({ head }) => head).join(', because of '))
    safe.name = text(links[0]?._tag) || text(links[0]?.name) || 'Error'
    const frames = told.map((one) => one.frames).find((lines) => lines.length > 0) ?? []
    safe.stack = [`${safe.name}: ${safe.message}`, ...frames].join('\n')
    return safe
  } catch {
    return new Error(UNREADABLE)
  }
}
