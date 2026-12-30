/**
 * What someone gave a site must not come back out with a failed query: not in the error's message or stack, nor on anything it carries.
 * With the real Drizzle, on D1's own interface (played over SQLite) and on bun:sqlite.
 */
import { Database, type SQLQueryBindings } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { inspect } from 'node:util'
import { eq, sql } from 'drizzle-orm'
import { drizzle as drizzleBun } from 'drizzle-orm/bun-sqlite'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { withoutValues } from './db'
import { plainError, reasonWithout } from './db/plain'

const person = sqliteTable('person', {
  id: integer('id').primaryKey(),
  name: text('name'),
  email: text('email').unique(),
  secret: text('secret'),
  role: text('role'),
})
const schema = { person }
const MARIA = { id: 7_654_321, name: 'Maria Sample', email: 'maria@example.com', secret: 'a-password-hash-0123', role: 'person' }
const VALUES = [String(MARIA.id), MARIA.name, 'Maria', MARIA.email, MARIA.secret]

/** The part of D1 that Drizzle asks. Its errors come one in the other, as D1's do. */
class Statement {
  constructor(
    readonly db: Database,
    readonly text: string,
    readonly values: SQLQueryBindings[] = [],
  ) {}
  bind = (...values: SQLQueryBindings[]) => new Statement(this.db, this.text, values)
  now() {
    try {
      return { success: true, meta: {}, results: this.db.query(this.text).all(...this.values) }
    } catch (error) {
      // As D1 says it, with SQLite's code at the end
      const message = `${(error as Error).message}: SQLITE_ERROR`
      throw new Error(`D1_ERROR: ${message}`, { cause: new Error(message) })
    }
  }
  all = async () => this.now()
  run = async () => this.now()
  async raw() {
    return this.now().results.map((row) => Object.values(row as object))
  }
}

const drivers = {
  D1: (db: Database) => {
    const binding = { prepare: (query: string) => new Statement(db, query), batch: async (all: Statement[]) => all.map((one) => one.now()) }
    return drizzleD1(binding as unknown as Parameters<typeof drizzleD1>[0], { schema })
  },
  // The two answer the same questions, one at once and one later
  'bun:sqlite': (db: Database) => drizzleBun(db, { schema }) as unknown as ReturnType<typeof drizzleD1<typeof schema>>,
}

function site(driver: keyof typeof drivers, wrap = true) {
  const sqlite = new Database(':memory:')
  sqlite.run('CREATE TABLE person (id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, secret TEXT, role TEXT)')
  sqlite.run('CREATE VIRTUAL TABLE words USING fts5(body)')
  const db = drivers[driver](sqlite)
  return { sqlite, db: wrap ? withoutValues(db) : db }
}

/** The error, and all a log or a page could print of it. */
async function failed(query: () => unknown) {
  try {
    await query()
  } catch (error) {
    if (!(error instanceof Error)) throw new Error('not an error', { cause: error })
    const all: string[] = []
    for (let one: unknown = error; one instanceof Error; one = one.cause)
      all.push(one.message, String(one.stack), ...Object.getOwnPropertyNames(one).map((name) => inspect(Reflect.get(one as object, name))))
    return { error, said: [...all, inspect(error, { depth: 9, showHidden: true }), Bun.inspect(error)].join('\n') }
  }
  throw new Error('it did not fail')
}
const without = (said: string) => {
  for (const value of VALUES) expect(said).not.toContain(value)
}

describe.each(['D1', 'bun:sqlite'] as const)('a failed query on %s', (driver) => {
  test('says which and why, never with what: a write, a change, a read, one row, a prepared one, the relational way, raw SQL', async () => {
    const { db, sqlite } = site(driver)
    const mine = eq(person.email, MARIA.email)
    const later = db
      .select()
      .from(person)
      .where(eq(person.email, sql.placeholder('email')))
      .prepare()
    const one = db.select().from(person).where(mine).limit(1).prepare()
    const relational = db.query.person.findFirst({ where: mine }).prepare()
    const added = db.insert(person).values(MARIA).prepare()
    const changed = db.update(person).set({ name: MARIA.name, secret: MARIA.secret }).where(mine).returning().prepare()
    sqlite.run('ALTER TABLE person RENAME TO people')
    const asked = [
      () => added.run(),
      () => added.execute(),
      () => changed.all(),
      () => later.all({ email: MARIA.email }),
      () => later.values({ email: MARIA.email }),
      () => one.get(),
      () => relational.execute(),
      () => db.run(sql`update person set name = ${MARIA.name}`),
      () => db.all(sql`select * from person where email = ${MARIA.email}`),
    ]
    for (const query of asked) {
      const { said } = await failed(async () => {
        const answer = await query()
        // Drizzle's own for bun:sqlite: asked when it is read
        return typeof answer === 'object' && answer !== null && 'sync' in answer
          ? (answer as unknown as { sync(): unknown }).sync()
          : answer
      })
      expect(said).toContain('no such table')
      without(said)
    }
  })

  test('keeps the database’s own reason as it is, code included', async () => {
    const { db } = site(driver)
    await db.insert(person).values(MARIA)
    const { error, said } = await failed(() => db.insert(person).values({ ...MARIA, id: 1 }))
    expect(said).toContain('UNIQUE constraint failed: person.email')
    without(said)
    if (driver === 'bun:sqlite') expect(error).toMatchObject({ name: 'SQLiteError', code: 'SQLITE_CONSTRAINT_UNIQUE' })
    else
      expect(error).toMatchObject({
        name: 'FailedQuery',
        cause: { message: 'D1_ERROR: UNIQUE constraint failed: person.email: SQLITE_ERROR' },
      })
  })

  test('not in a reason that repeats what was asked either', async () => {
    const { db } = site(driver)
    for (const [asked, reason] of [
      [sql`select * from words where words match ${`${MARIA.name} "`}`, 'unterminated string'],
      [sql`select * from words where words match ${`(${MARIA.name}`}`, 'fts5: syntax error near'],
      [sql`select * from words where words match ${`${MARIA.name}: x`}`, 'syntax error|no such column'],
      [sql`select json_extract('{}', ${MARIA.email})`, 'JSON path'],
      // Words of a reason among the values don't switch the cleaning off
      [sql`select json_extract('{}', ${`${MARIA.name} constraint failed`})`, 'JSON path'],
      [sql`select * from words where words match ${`*${MARIA.name}`}`, 'special query'],
    ] as const) {
      const { said } = await failed(() => db.all(asked))
      expect(said).toMatch(new RegExp(reason, 'i'))
      without(said)
    }
  })

  test('in a transaction', async () => {
    const { db, sqlite } = site(driver)
    sqlite.run("CREATE TRIGGER no BEFORE INSERT ON person BEGIN SELECT RAISE(ABORT, 'away'); END")
    const { said } = await failed(() =>
      db.transaction((tx): Promise<unknown> => {
        const query = tx.insert(person).values(MARIA)
        // One that waits for nothing has to run at once
        return driver === 'D1' ? query.execute() : (query as unknown as { run(): Promise<unknown> }).run()
      }),
    )
    expect(said).toContain('away')
    without(said)
  })

  test('answers as before when nothing fails', async () => {
    const { db } = site(driver)
    await db.insert(person).values(MARIA)
    expect(await db.select().from(person).where(eq(person.email, MARIA.email))).toEqual([MARIA])
    expect(await db.query.person.findFirst()).toEqual(MARIA)
    expect(await db.$count(person)).toBe(1)
  })
})

test('D1: a batch that fails', async () => {
  const { db } = site('D1')
  const insert = db.insert(person).values(MARIA)
  const search = db.all(sql`select * from words where words match ${`(${MARIA.name}`}`)
  expect((await failed(() => db.batch([insert, insert]))).said).toContain('UNIQUE constraint failed')
  for (const queries of [[insert, insert] as const, [search] as const]) without((await failed(() => db.batch(queries))).said)
  expect(await db.batch([db.select().from(person)])).toEqual([[MARIA]])
})

test('this test would see the values: without the wrapper they are there', async () => {
  const { db } = site('D1', false)
  await db.insert(person).values(MARIA)
  const { said } = await failed(() => db.insert(person).values(MARIA))
  for (const value of VALUES) expect(said).toContain(value)
  const { db: bun } = site('bun:sqlite', false)
  expect((await failed(() => bun.all(sql`select json_extract('{}', ${MARIA.email})`))).said).toContain(MARIA.email)
})

test.each([
  ['D1_ERROR: no such column: maria: SQLITE_ERROR', 'D1_ERROR: no such column: …: SQLITE_ERROR'],
  ['no such column: maria at offset 3: SQLITE_ERROR', 'no such column: … at offset 3: SQLITE_ERROR'],
  ['UNIQUE constraint failed: person.maria', 'UNIQUE constraint failed: person.maria'],
  ['no such table: person', 'no such table: person'],
  ['database is locked', 'database is locked'],
])('a reason: %s', (reason, said) => {
  expect(reasonWithout(reason, ['Maria: is locked', 12])).toBe(said)
})

test('an error that can’t be changed is replaced', () => {
  const frozen = Object.freeze(new Error("bad JSON path: 'maria@example.com'"))
  expect(plainError(frozen, [MARIA.email])).toMatchObject({ message: "bad JSON path: '…'" })
})

test('refuses a handle whose insides it doesn’t know, before any query', () => {
  const session = { prepareQuery: () => ({ run() {}, all() {}, get() {}, values() {} }) }
  expect(() => withoutValues({ session })).not.toThrow()
  expect(() => withoutValues({})).toThrow('withoutValues')
  expect(() => withoutValues({ session: {} })).toThrow('withoutValues')
  expect(() => withoutValues({ session: { prepareQuery: () => ({ run() {}, all() {}, get() {} }) } })).toThrow('withoutValues')
})

test('a very long reason is left out, and takes no time', () => {
  const database = new Database(':memory:')
  database.run('create virtual table note using fts5(body)')
  const db = withoutValues(drizzleBun(database))
  const started = performance.now()
  expect(() => db.all(sql`select * from note where note match ${`*${'['.repeat(200_000)}`}`)).toThrow('a reason too long to repeat')
  expect(performance.now() - started).toBeLessThan(1000)
})
