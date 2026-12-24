/** An app's sign-in tables in Drizzle, for tests: every column the preset and username changes need. */
import { getTableConfig, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const at = () => integer({ mode: 'timestamp_ms' })
export const schema = {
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
export const TABLES = Object.values(schema).map((table) => {
  const { name, columns } = getTableConfig(table)
  const each = columns.map((one) => `"${one.name}" ${one.getSQLType()}${one.primary ? ' PRIMARY KEY' : one.isUnique ? ' UNIQUE' : ''}`)
  return `CREATE TABLE "${name}" (${each.join()})`
})
