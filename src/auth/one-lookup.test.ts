import { AsyncLocalStorage } from 'node:async_hooks'
import { Database } from 'bun:sqlite'
import { beforeEach, expect, setDefaultTimeout, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { authSettings, oneLookup, standardAuthOptions } from '../auth'
import { schema, TABLES } from './drizzle-tables.test-support'

setDefaultTimeout(60_000)
const SITE = 'http://localhost:3000'
const PASSWORD = 'correct horse battery'
const inRequest = new AsyncLocalStorage<object>()
const requestNow = () => inRequest.getStore() ?? null
/** Runs as one request to the site. */
const request = <Answer>(work: () => Promise<Answer>) => inRequest.run({}, work)

function site(db: Database, asked: string[]) {
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1' }),
    database: oneLookup(
      drizzleAdapter(drizzle(db, { logger: { logQuery: (query) => asked.push(query) } }), { provider: 'sqlite', schema }),
      requestNow,
    ),
    admin: { defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set(),
    usernameFallback: 'member',
  })
  return betterAuth({ ...options, session: { ...options.session, cookieCache: { enabled: false } } })
}

let db: Database
let asked: string[]
let auth: ReturnType<typeof site>
const sessions = () => asked.filter((query) => /^select.*from "session"/i.test(query)).length

beforeEach(() => {
  db = new Database(':memory:')
  for (const table of TABLES) db.run(table)
  asked = []
  auth = site(db, asked)
})

/** A new account, signed in: its headers. */
async function join(username: string): Promise<Headers> {
  const body = { name: username, username, email: `${username}@example.com`, password: PASSWORD }
  const answer = await auth.api.signUpEmail({ body, headers: new Headers({ origin: SITE }), asResponse: true })
  expect(answer.status).toBe(200)
  asked.length = 0
  return new Headers({ origin: SITE, authorization: `Bearer ${answer.headers.get('set-auth-token') ?? ''}` })
}
const who = async (headers: Headers) => (await auth.api.getSession({ headers }))?.user

test('one request asks once who is signed in, also when asked together, and each asker has its own copy', async () => {
  const ana = await join('ana')
  await request(async () => {
    const [one, two] = await Promise.all([who(ana), who(ana)])
    if (one) one.role = 'admin'
    expect(two?.role).toBe('user')
    expect((await who(ana))?.role).toBe('user')
  })
  expect(sessions()).toBe(1)
})

test('the next request asks again: a role, a suspension or an ended session counts there', async () => {
  const ana = await join('ana')
  expect((await request(() => who(ana)))?.role).toBe('user')
  db.run("UPDATE user SET role = 'admin'")
  expect((await request(() => who(ana)))?.role).toBe('admin')
  db.run('DELETE FROM session')
  expect(await request(() => who(ana))).toBeUndefined()
})

test('a change in the same request is seen by what follows in it', async () => {
  const [ana, bob] = [await join('ana'), await join('bob')]
  const bobId = (await who(bob))?.id ?? ''
  db.run("UPDATE user SET role = 'admin' WHERE username = 'ana'")
  await request(async () => {
    expect((await who(bob))?.role).toBe('user')
    await auth.api.setRole({ body: { userId: bobId, role: 'admin' }, headers: ana })
    expect((await who(bob))?.role).toBe('admin')
    await auth.api.banUser({ body: { userId: bobId }, headers: ana })
    expect(await who(bob)).toBeUndefined()
    await auth.api.updateUser({ body: { name: 'Ana the fast' }, headers: ana })
    expect((await who(ana))?.name).toBe('Ana the fast')
    await auth.api.signOut({ headers: ana })
    expect(await who(ana)).toBeUndefined()
  })
})

test('two people at the same moment, and two in one request, each get their own account', async () => {
  const people = [await join('ana'), await join('bob')] as const
  const seen = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      request(async () => [(await who(people[i % 2 ? 1 : 0]))?.name, (await who(people[i % 2 ? 1 : 0]))?.name]),
    ),
  )
  for (const [i, names] of seen.entries()) expect(names).toEqual(Array(2).fill(i % 2 ? 'bob' : 'ana'))
  expect(sessions()).toBe(20)
  await request(async () => {
    expect((await who(people[0]))?.name).toBe('ana')
    expect((await who(people[1]))?.name).toBe('bob')
    expect(await who(new Headers())).toBeUndefined()
  })
})

test('outside a request nothing is shared, and a failed question is asked again', async () => {
  const ana = await join('ana')
  await who(ana)
  await who(ana)
  expect(sessions()).toBe(2)
  await request(async () => {
    db.run('ALTER TABLE session RENAME TO away')
    expect(await who(ana).catch(() => 'failed')).toBe('failed')
    db.run('ALTER TABLE away RENAME TO session')
    expect((await who(ana))?.name).toBe('ana')
  })
})

test('Better Auth still checks its tables', async () => {
  expect((await auth.$context).checkSchema).toBeFunction()
})

/** A table whose writes take a moment, and the questions that reach it. */
function slowTable() {
  const table = { name: 'before' }
  const asks = { reads: 0 }
  /** Written at once, answered later: as a database that has the change before the caller knows. */
  const update = async (change: { update: { name: string } }) => {
    await Promise.resolve()
    table.name = change.update.name
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  const slow = {
    findOne: async () => (asks.reads++, { ...table }),
    update,
    transaction: async (work: (trx: object) => Promise<unknown>) => work({ update }),
  }
  // Only what these tests ask of an adapter
  const adapter = oneLookup(() => slow as never, requestNow)({})
  const question = { model: 'session', where: [{ field: 'token', value: 'x' }] }
  return {
    asks,
    adapter,
    ask: () => adapter.findOne<{ name: string }>(question),
    change: (name: string) => ({ ...question, update: { name } }),
  }
}

test('an answer shared before a write is not given to someone who asks while it runs', async () => {
  const { asks, adapter, ask, change } = slowTable()
  await request(async () => {
    expect(await ask()).toEqual({ name: 'before' })
    const writing = adapter.update(change('after'))
    await new Promise((resolve) => setTimeout(resolve, 1))
    expect(await ask()).toEqual({ name: 'after' })
    expect(asks.reads).toBe(2)
    await writing
    // Read during the write: not kept after it
    expect(await ask()).toEqual({ name: 'after' })
    expect(asks.reads).toBe(3)
  })
})

test('a write inside a transaction is seen by what follows in it', async () => {
  const { adapter, ask, change } = slowTable()
  await request(async () => {
    await adapter.transaction(async (trx) => {
      expect(await ask()).toEqual({ name: 'before' })
      await trx.update(change('inside'))
      expect(await ask()).toEqual({ name: 'inside' })
    })
  })
})
