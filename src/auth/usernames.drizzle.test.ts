/**
 * Username changes through Better Auth's Drizzle adapter, as apps run them. A name whose hold is over, while its last owner still waits
 * for their next change, goes to somebody else only when `updateMany` answers how many rows it changed. Each adapter counts in its own way.
 */
import { Database } from 'bun:sqlite'
import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { getTableConfig, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { authSettings, standardAuthOptions } from '../auth'

const SITE = 'http://localhost:3000'
const DAY = 86_400_000
const START = Date.UTC(2027, 0, 1)
const at = () => integer({ mode: 'timestamp_ms' })
const schema = {
  user: sqliteTable('user', {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: integer({ mode: 'boolean' }).notNull(),
    image: text(),
    createdAt: at().notNull(),
    updatedAt: at().notNull(),
    role: text(),
    banned: integer({ mode: 'boolean' }),
    banReason: text(),
    banExpires: at(),
    username: text().unique(),
    displayUsername: text(),
  }),
  session: sqliteTable('session', {
    id: text().primaryKey(),
    expiresAt: at().notNull(),
    token: text().notNull().unique(),
    createdAt: at().notNull(),
    updatedAt: at().notNull(),
    ipAddress: text(),
    userAgent: text(),
    userId: text().notNull(),
    impersonatedBy: text(),
  }),
  account: sqliteTable('account', {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: at(),
    refreshTokenExpiresAt: at(),
    scope: text(),
    password: text(),
    createdAt: at().notNull(),
    updatedAt: at().notNull(),
  }),
  verification: sqliteTable('verification', {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: at().notNull(),
    createdAt: at().notNull(),
    updatedAt: at().notNull(),
  }),
  passkey: sqliteTable('passkey', {
    id: text().primaryKey(),
    name: text(),
    publicKey: text().notNull(),
    userId: text().notNull(),
    credentialID: text().notNull(),
    counter: integer().notNull(),
    deviceType: text().notNull(),
    backedUp: integer({ mode: 'boolean' }).notNull(),
    transports: text(),
    createdAt: at(),
    aaguid: text(),
  }),
  rateLimit: sqliteTable('rateLimit', {
    id: text().primaryKey(),
    key: text().notNull().unique(),
    count: integer().notNull(),
    lastRequest: integer().notNull(),
  }),
  usernameHold: sqliteTable('usernameHold', {
    id: text().primaryKey(),
    username: text().notNull().unique(),
    userId: text().notNull(),
    changedAt: at().notNull(),
    until: at().notNull(),
  }),
}
const TABLES = Object.values(schema).map((table) => {
  const { name, columns } = getTableConfig(table)
  const each = columns.map((one) => `"${one.name}" ${one.getSQLType()}${one.primary ? ' PRIMARY KEY' : one.isUnique ? ' UNIQUE' : ''}`)
  return `CREATE TABLE "${name}" (${each.join()})`
})

async function site(miscounted?: number) {
  const db = new Database(':memory:')
  for (const table of TABLES) db.run(table)
  const auth = betterAuth(
    standardAuthOptions({
      openPaths: ['/update-user'],
      appName: 'Example',
      siteUrl: SITE,
      settings: authSettings({ E2E: '1' }),
      database: drizzleAdapter(drizzle(db), { provider: 'sqlite', schema }),
      admin: { defaultRole: 'user', adminRoles: ['admin'] },
      takenUsernames: async () => new Set(),
      usernameFallback: 'member',
      usernameChanges: { holdDays: 7, changeEveryDays: 30 },
    }),
  )
  if (miscounted !== undefined) {
    const { adapter } = await auth.$context
    const { updateMany } = adapter
    adapter.updateMany = async (input) => {
      await updateMany(input)
      return miscounted
    }
  }
  const post = (path: string, body: unknown, token = '') =>
    auth.handler(
      new Request(`${SITE}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE, authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }),
    )
  const join = async (username: string) => {
    const answer = await post('/sign-up/email', {
      name: username,
      username,
      email: `${username}@example.com`,
      password: 'correct horse battery',
    })
    expect(answer.status).toBe(200)
    const token = answer.headers.get('set-auth-token') ?? ''
    return async (to: string) => (await post('/update-user', { username: to }, token)).status
  }
  return { ana: await join('ana'), bob: await join('bob') }
}

afterEach(() => void setSystemTime())

test('a name whose hold is over goes to somebody else, also while its last owner waits for their next change', async () => {
  setSystemTime(new Date(START))
  const { ana, bob } = await site()
  expect(await ana('dora')).toBe(200)
  // Past the minute that a claim lasts, and until the hold is over
  for (const later of [2 * 60_000, 6 * DAY]) {
    setSystemTime(new Date(START + later))
    expect(await bob('ana')).toBe(400)
  }
  setSystemTime(new Date(START + 8 * DAY))
  expect(await ana('elif')).toBe(400)
  expect(await bob('ana')).toBe(200)
})

test('this test would see an adapter that counts nothing', async () => {
  setSystemTime(new Date(START))
  const { ana, bob } = await site(0)
  expect(await ana('dora')).toBe(200)
  setSystemTime(new Date(START + 8 * DAY))
  expect(await bob('ana')).toBe(400)
})
