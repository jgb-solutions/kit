/**
 * What a passkey sign-in is worth, in any order of sign-ins, waiting and new passwords, on a real Better Auth and an in-memory
 * database. The signature itself is Better Auth's work and is played here; recent-passkey.integration.test.ts uses real passkeys.
 */
import { Database } from 'bun:sqlite'
import { afterEach, expect, setSystemTime, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import * as fc from 'fast-check'
import { authSettings, standardAuthOptions } from '../auth'
import { recentPasskey } from './recent-passkey'

const SITE = 'http://localhost:3000'
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const START = Date.now()

const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }

async function site() {
  const db = new Database(':memory:')
  const options = standardAuthOptions({
    openPaths: ['/passkey/new-password', '/passkey/recent-sign-in'],
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1' }),
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set(),
    usernameFallback: 'member',
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const context = await auth.$context
  const call = (path: string, token: string, body?: unknown) =>
    auth.handler(
      new Request(`${SITE}/api/auth${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { origin: SITE, authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  for (const username of ['ana', 'bob'])
    await call('/sign-up/email', '', { name: username, username, email: `${username}@example.com`, password: 'correct horse battery' })
  const idOf = (username: string) => db.query<{ id: string }, [string]>('SELECT id FROM user WHERE username = ?').get(username)?.id ?? ''
  const [ana, bob] = [idOf('ana'), idOf('bob')]

  return {
    db,
    ana,
    bob,
    call,
    async session() {
      return (await context.internalAdapter.createSession(ana)).token
    },
    /** What Better Auth has done when it calls the plugin after a passkey: a session, and the answer the device gave. */
    async passkeySignIn({ checked, path }: { checked: boolean; path: string }) {
      const session = await context.internalAdapter.createSession(ana)
      const user = await context.internalAdapter.findUserById(ana)
      if (!user) throw new Error('no Ana')
      const data = new Uint8Array(37)
      data[32] = checked ? 0x05 : 0x01
      const response = { id: 'the-passkey', response: { authenticatorData: Buffer.from(data).toString('base64url') } }
      // Its type knows no body or path: this hook declares none
      const input: object = { path, body: { response }, context: { ...context, newSession: { session, user } } }
      for (const { handler } of recentPasskey().hooks.after) await handler(input)
      return session.token
    },
  }
}

afterEach(() => {
  setSystemTime()
})

const PATHS = ['/passkey/verify-authentication', '/passkey/verify-registration'] as const
const step = fc.oneof(
  { weight: 2, arbitrary: fc.record({ checked: fc.boolean(), path: fc.constantFrom(...PATHS, PATHS[0], PATHS[0]) }) },
  { weight: 1, arbitrary: fc.constant({ password: true } as const) },
  { weight: 2, arbitrary: fc.record({ minutes: fc.constantFrom(1, 4, 5, 6) }) },
  { weight: 1, arbitrary: fc.record({ change: fc.nat(4) }) },
)
/** The passkey: whose it is, and how long before now it was added; and how long before that the account was made. */
const passkey = fc.record({
  /** A second row under the same identifier, from before there could be only one. */
  twice: fc.oneof({ weight: 6, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
  mine: fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
  age: fc.constantFrom(0, DAY, 7 * DAY - MINUTE * 30, 7 * DAY, 30 * DAY),
  after: fc.constantFrom(0, 60 * MINUTE, 61 * MINUTE, 30 * DAY),
})

test('only a checked, trusted passkey of one’s own stands in for the password: once, for 5 minutes, in that session', async () => {
  const { db, ana, bob, call, session, passkeySignIn } = await site()
  await fc.assert(
    fc.asyncProperty(passkey, fc.array(step, { minLength: 2, maxLength: 10 }), async ({ twice, mine, age, after }, steps) => {
      let now = START
      setSystemTime(new Date(now))
      db.run('DELETE FROM session')
      db.run('DELETE FROM verification')
      db.run('DELETE FROM passkey')
      const added = now - age
      db.run('UPDATE user SET createdAt = ?', [new Date(added - after).toISOString()])
      for (const id of twice ? ['p', 'q'] : ['p'])
        db.run(
          `INSERT INTO passkey (id, publicKey, userId, credentialID, counter, deviceType, backedUp, createdAt)
         VALUES (?, 'k', ?, 'the-passkey', 0, 'singleDevice', 0, ?)`,
          [id, mine ? ana : bob, new Date(added).toISOString()],
        )
      /** Until when each session may change the password. */
      let sessions: { token: string; until: number }[] = []

      for (const one of steps) {
        if ('minutes' in one) {
          now += one.minutes * MINUTE
          setSystemTime(new Date(now))
        } else if ('password' in one) sessions.push({ token: await session(), until: 0 })
        else if ('checked' in one) {
          const trusted = now - added >= 7 * DAY || after <= 60 * MINUTE
          const counts = one.path === PATHS[0] && mine && !twice && one.checked && trusted
          sessions.push({ token: await passkeySignIn(one), until: counts ? now + 5 * MINUTE : 0 })
        } else {
          const who = sessions[one.change]
          if (!who) continue
          const { status } = await call('/passkey/new-password', who.token, { newPassword: 'a brand new password' })
          expect(status === 200).toBe(who.until > now)
          // Spent, and everybody else is signed out
          if (status === 200) sessions = [{ token: who.token, until: 0 }]
        }
        for (const { token, until } of sessions)
          expect(await (await call('/passkey/recent-sign-in', token)).json()).toMatchObject({ recent: until > now })
        expect(db.query<{ n: number }, []>('SELECT count(*) AS n FROM session').get()?.n).toBe(sessions.length)
      }
    }),
    { numRuns: 150 },
  )
}, 60_000)
