import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { inspect } from 'node:util'
import { DrizzleQueryError, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { Effect, Schema } from 'effect'
import { z } from 'zod'
import { withoutValues } from './db'
import { forTheLog, safeError } from './log'

const SECRET = 'maria@example.com'

/** Everything a log or a tracker would hold of it. */
const written = (error: unknown) => {
  const safe = safeError(error)
  return [forTheLog(error), inspect(safe, { depth: 20 }), safe instanceof Error ? safe.stack : ''].join('\n')
}
/** It does hold the secret, and nothing written of it does, also when it caused something else. */
function keptOut(error: unknown) {
  expect(inspect(error, { depth: 20, showHidden: true })).toContain(SECRET)
  expect(written(error)).not.toContain(SECRET)
  expect(written(new Error(`page failed: ${SECRET}`, { cause: error }))).not.toContain(SECRET)
  return forTheLog(error)
}

test('an ordinary error: its name, code and message, where it was thrown, and what caused it', () => {
  const cause = Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED', command: [SECRET] })
  const said = forTheLog(new TypeError('fetch failed', { cause }))
  expect(said).toStartWith('TypeError: fetch failed\n')
  expect(said).toContain('\nbecause of Error (ECONNREFUSED): connect refused\n')
  expect(said).toMatch(/\n\s+at .*log\.test\.ts:\d+/)
  expect(said).not.toContain(SECRET)
  // A tracker keeps its class and its fields
  const own = new RangeError('too far')
  expect(safeError(own)).toBe(own)
  expect(safeError('gone')).toBe('gone')
  expect([forTheLog('gone'), forTheLog(null), forTheLog(undefined), forTheLog(7)]).toEqual([
    'gone',
    'a thrown null',
    'a thrown undefined',
    'a thrown number',
  ])
})

test('several at once, and one that goes round', () => {
  const both = new AggregateError([new Error('first'), new Error('second')], 'all failed')
  both.cause = both
  for (const part of ['all failed', 'first', 'second']) expect(forTheLog(both)).toContain(part)
})

test('SQLite through Drizzle, wrapped by kit/db or not', async () => {
  const db = drizzle(new Database(':memory:'))
  const asked = async (query: ReturnType<typeof sql>, handle = db) => {
    try {
      return handle.all(query)
    } catch (error) {
      return error
    }
  }
  expect(keptOut(await asked(sql`select json_extract('{}', ${SECRET})`))).toContain("bad JSON path: '…'")
  const wrapped = await asked(sql`select json_extract('{}', ${SECRET})`, withoutValues(drizzle(new Database(':memory:'))))
  expect(written(wrapped)).not.toContain(SECRET)
  expect(forTheLog(await asked(sql`select * from person`))).toContain('no such table: person')
  db.run(sql`create table person (email text unique)`)
  db.run(sql`insert into person values (${SECRET})`)
  expect(forTheLog(await asked(sql`insert into person values (${SECRET})`))).toContain('UNIQUE constraint failed: person.email')
})

test('D1 through Drizzle: our SQL and names, no value', async () => {
  const failing = async (reason: string) => {
    const statement = { bind: () => statement, all: () => Promise.reject(new Error(reason)) }
    const binding: Parameters<typeof drizzleD1>[0] = Object.assign(Object.create(null), { prepare: () => statement })
    return drizzleD1(binding)
      .all(sql`select nothing from person where email = ${SECRET}`)
      .then(null, (error: unknown) => error)
  }
  const missing = keptOut(await failing('D1_ERROR: no such column: nothing at offset 7: SQLITE_ERROR'))
  expect(missing).toContain('Failed query: select nothing from person where email = ?')
  expect(missing).toContain('no such column: nothing at offset 7: SQLITE_ERROR')
  expect(keptOut(await failing(`D1_ERROR: no such column: ${SECRET}: SQLITE_ERROR`))).toContain('no such column: …: SQLITE_ERROR')
  // Nobody knows the values any more: what isn't in our SQL is left out
  expect(forTheLog(new Error(`D1_ERROR: unknown special query: ${SECRET}: SQLITE_ERROR`))).toContain(
    'unknown special query: …: SQLITE_ERROR',
  )
})

test('Postgres: the code, table, column and constraint, and its own words only for what is ours', () => {
  const refused = (fields: object, message = `duplicate key: ${SECRET}`) =>
    Object.assign(new Error(message), { name: 'PostgresError', severity: 'ERROR', ...fields })
  const twice = refused({
    code: '23505',
    table_name: 'people',
    constraint_name: 'people_pkey',
    detail: `Key (email)=(${SECRET}) already exists.`,
  })
  expect(keptOut(twice)).toStartWith('PostgresError (23505): (people, people_pkey)\n')
  expect(keptOut(refused({ code: '22P02' }))).toStartWith('PostgresError (22P02)\n')
  expect(keptOut(new DrizzleQueryError('insert into people values ($1)', [SECRET], twice))).toContain(
    'Failed query: insert into people values ($1)',
  )
  expect(forTheLog(refused({ code: '42703' }, 'column "nothing" does not exist'))).toContain('(42703): column "nothing" does not exist')
  // As Effect's SQL client gives it
  const reason = Object.assign(new Error(SECRET, { cause: twice }), { _tag: 'UniqueViolation' })
  const effect = Object.assign(new Error(SECRET), { _tag: 'SqlError', reason })
  const said = keptOut(Object.assign(new Error(SECRET), { _tag: 'DbError', op: 'people.add', cause: effect }))
  for (const part of ['DbError: people.add', 'because of UniqueViolation', '(23505): (people, people_pkey)']) expect(said).toContain(part)
})

test('a value that looks like a line of the stack', () => {
  const error = Object.assign(new Error(`invalid input: "\n    at ${SECRET} (/a.ts:1:1)"`), { severity: 'ERROR', code: '22P02' })
  keptOut(error)
  error.message = 'changed after it was thrown'
  expect(written(error)).not.toContain(SECRET)
})

test('a failed check: where, never what was there, nor the key of a record', async () => {
  const schema = z.object({ people: z.record(z.string(), z.object({ age: z.number() })) })
  const zod = schema.safeParse({ people: { [SECRET]: { age: SECRET } } }).error
  expect(keptOut(zod)).toStartWith("ZodError: didn't pass its check, at: ….….…")
  const row = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ email: Schema.Literal('x') })))([{ email: SECRET }])
  const effect: unknown = await Effect.runPromise(Effect.flip(row))
  // The rows of a query: a column is ours
  expect(keptOut(Object.assign(new Error(SECRET), { _tag: 'DbError', op: 'people.read', cause: effect }))).toContain(
    'SchemaError: [0]["email"]',
  )
})

test('one that can’t even be read', () => {
  const unreadable = Object.defineProperty(new Error(SECRET), 'cause', {
    get() {
      throw new Error(SECRET)
    },
  })
  expect(forTheLog(unreadable)).toBe('an error that could not be read')
  expect(written(unreadable)).not.toContain(SECRET)
})
