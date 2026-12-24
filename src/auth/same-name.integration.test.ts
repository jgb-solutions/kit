/**
 * People with the same name who sign up with Google at the same moment, with a real Better Auth, its callback, and a Google played here.
 * Each has their own account and username, on a database with transactions and on one without (D1).
 */
import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { authSettings, memoryRateLimit, standardAuthOptions } from '../auth'
import { schema, TABLES } from './drizzle-tables.test-support'

const SITE = 'http://localhost:3000'
const keys = await generateKeyPair('RS256')
const realFetch = globalThis.fetch

beforeAll(async () => {
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' }
  const fake = async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('https://www.googleapis.com/oauth2/v3/certs')) return Response.json({ keys: [jwk] })
    if (!url.startsWith('https://oauth2.googleapis.com/token')) return realFetch(input, init)
    // The code Google gave this browser says who they are
    const sub = new URLSearchParams(String(init?.body)).get('code') ?? ''
    const token = await new SignJWT({ email: `${sub}@example.com`, email_verified: true, name: 'Ana Lopez' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer('https://accounts.google.com')
      .setAudience('web-client')
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(keys.privateKey)
    return Response.json({ access_token: 'a', token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile', id_token: token })
  }
  globalThis.fetch = Object.assign(fake, { preconnect: realFetch.preconnect })
})
afterAll(() => {
  globalThis.fetch = realFetch
})

/**
 * A database with real transactions, played on SQLite: after an error everything in the transaction is refused, as Postgres does, and
 * the accounts it made go.
 */
function withTransactions(database: ReturnType<typeof drizzleAdapter>, db: Database): ReturnType<typeof drizzleAdapter> {
  return (options) => {
    const adapter = database(options)
    adapter.transaction = async (work) => {
      let aborted = false
      const made: string[] = []
      const guard = <I, O>(query: (input: I) => Promise<O>) => {
        return async (input: I) => {
          if (aborted) throw new Error('current transaction is aborted')
          try {
            return await query(input)
          } catch (error) {
            aborted = true
            throw error
          }
        }
      }
      try {
        return await work({
          ...adapter,
          findOne: guard(adapter.findOne) as typeof adapter.findOne,
          findMany: guard(adapter.findMany) as typeof adapter.findMany,
          create: guard(async (input: Parameters<typeof adapter.create>[0]) => {
            const row = await adapter.create(input)
            if (input.model === 'user') made.push(String(row.id))
            return row
          }) as typeof adapter.create,
        })
      } catch (error) {
        for (const id of made) db.run('delete from user where id = ?', [id])
        throw error
      }
    }
    return adapter
  }
}

async function setup(kind: 'transactions' | 'none') {
  const db = new Database(':memory:')
  for (const table of TABLES) db.run(table)
  const plain = drizzleAdapter(drizzle(db), { provider: 'sqlite', schema })
  /** How many people wait to learn whether a name is free before anybody goes on: all at the same moment. */
  let together = 0
  let questions = 0
  let waiting: (() => void)[] = []
  const options = standardAuthOptions({
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1', GOOGLE_CLIENT_ID: 'web-client', GOOGLE_CLIENT_SECRET: 'secret' }),
    database: kind === 'none' ? plain : withTransactions(plain, db),
    admin: { defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async (names) => {
      questions += 1
      const used = new Set(
        names.filter((name) => db.query<{ id: string }, [string]>('select id from user where username = ?').get(name) !== null),
      )
      if (together > 0) {
        await new Promise<void>((go) => {
          waiting.push(go)
          if (waiting.length < together) return
          together = 0
          for (const next of waiting) next()
          waiting = []
        })
      }
      return used
    },
    usernameFallback: 'member',
    usernameChanges: {},
    rateLimitStorage: memoryRateLimit(),
    signUpEmail: 'none',
  })
  const auth = betterAuth(options)
  const ask = (path: string, cookie: string, body?: unknown) =>
    auth.handler(
      new Request(`${SITE}/api/auth${path}`, {
        headers: { origin: SITE, 'content-type': 'application/json', cookie },
        ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      }),
    )
  const cookies = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.split(';')[0])
  /** Continue with Google: where they land, and whether they are signed in. */
  async function google(sub: string) {
    const started = await ask('/sign-in/social', '', { provider: 'google', callbackURL: '/in', errorCallbackURL: '/failed' })
    const { url } = (await started.json()) as { url: string }
    const state = new URL(url).searchParams.get('state') ?? ''
    const answer = await ask(`/callback/google?code=${sub}&state=${encodeURIComponent(state)}`, cookies(started).join('; '))
    return { to: answer.headers.get('location'), signedIn: cookies(answer).some((cookie) => cookie?.includes('session_token=')) }
  }
  const usernames = () =>
    db
      .query<{ username: string; displayUsername: string }, []>('select username, displayUsername from user order by createdAt')
      .all()
      .map((row) => row.username)
  const signUp = (body: object) => ask('/sign-up/email', '', body)
  return { db, google, signUp, usernames, asked: () => questions, atOnce: (people: number) => void (together = people) }
}

const count = (db: Database, table: 'user' | 'account') => db.query<{ n: number }, []>(`select count(*) as n from ${table}`).get()?.n
const IN = { to: '/in', signedIn: true }

for (const kind of ['none', 'transactions'] as const)
  describe(kind === 'none' ? 'a database without transactions (D1)' : 'a database with transactions', () => {
    test('twelve people called Ana Lopez at the same moment: each is in, with a username of their own', async () => {
      const { google, usernames, atOnce, db } = await setup(kind)
      atOnce(12)
      const people = Array.from({ length: 12 }, (_, i) => `ana${i}`)
      expect(await Promise.all(people.map(google))).toEqual(people.map(() => IN))
      expect(new Set(usernames()).size).toBe(12)
      expect(usernames().filter((name) => name === 'analopez')).toHaveLength(1)
      expect(usernames().every((name) => /^analopez\d*$/.test(name))).toBe(true)
      expect([count(db, 'user'), count(db, 'account')]).toEqual([12, 12])
    })

    test('the same person twice at the same moment gets one account', async () => {
      const { google, atOnce, db } = await setup(kind)
      atOnce(2)
      const landed = await Promise.all([google('ana'), google('ana')])
      expect(landed.filter(({ signedIn }) => signedIn).length).toBeGreaterThanOrEqual(1)
      expect([count(db, 'user'), count(db, 'account')]).toEqual([1, 1])
      expect(await google('ana')).toEqual(IN)
    })

    test('a sign-up form without a username, sent twice at once, still makes one account', async () => {
      const { signUp, atOnce, db } = await setup(kind)
      atOnce(2)
      const form = { name: 'Ana Lopez', password: 'correct horse battery' }
      const answers = await Promise.all([signUp(form), signUp(form)])
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 422])
      expect(count(db, 'user')).toBe(1)
    })

    test('a database that refuses every account is not asked again and again', async () => {
      const { google, db, asked } = await setup(kind)
      db.run("create trigger full before insert on user begin select raise(abort, 'disk full'); end")
      expect((await google('ana')).signedIn).toBe(false)
      // Once to choose a name, once to see whether somebody took it meanwhile
      expect([asked(), count(db, 'user')]).toEqual([2, 0])
    })
  })
