/**
 * A database with one connection (`bun:sqlite` given to Better Auth directly): during a sign-up's transaction nobody else can ask it
 * anything. What the preset asks meanwhile has to go through that transaction, or both wait for each other for ever.
 */
import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { authSettings, standardAuthOptions } from '../auth'

const SITE = 'http://localhost:3000'

test('a sign-up without a username is answered, passes over a held name, and the next one is answered too', async () => {
  const db = new Database(':memory:')
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1' }),
    database: db,
    admin: { defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set(),
    usernameFallback: 'member',
    usernameChanges: {},
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const signUp = async (name: string, email: string) => {
    const answer = await auth.handler(
      new Request(`${SITE}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { origin: SITE, 'content-type': 'application/json' },
        body: JSON.stringify({ name, email, password: 'correct horse battery' }),
      }),
    )
    return answer.status
  }
  const username = (email: string) =>
    db.query<{ username: string }, [string]>('select username from user where email = ?').get(email)?.username

  expect(await signUp('Ben Cole', 'ben@example.com')).toBe(200)
  expect(username('ben@example.com')).toBe('bencole')
  const ben = db.query<{ id: string }, []>('select id from user').get()?.id ?? ''
  const { adapter } = await auth.$context
  const until = new Date(Date.now() + 60_000)
  await adapter.create({ model: 'usernameHold', data: { username: 'analopez', userId: ben, changedAt: new Date(), until } })
  expect(await signUp('Ana Lopez', 'ana@example.com')).toBe(200)
  expect(username('ana@example.com')).toMatch(/^analopez\d+$/)
}, 3000)
