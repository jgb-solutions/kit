/**
 * Usernames under any order of changes, with a real Better Auth on an in-memory database: three people, four names, days that go by.
 * A name someone holds is never given to someone else, also when two changes run at the same moment.
 */
import { Database } from 'bun:sqlite'
import { afterEach, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import * as fc from 'fast-check'
import { authSettings, standardAuthOptions } from '../auth'

const SITE = 'http://localhost:3000'
const DAY = 86_400_000
const START = Date.now()
const PEOPLE = ['ana', 'bob', 'cleo'] as const
const NAMES = ['ana', 'bob', 'cleo', 'dora', 'elif'] as const
type Person = (typeof PEOPLE)[number]
type Name = (typeof NAMES)[number]

const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }
const db = new Database(':memory:')
const options = standardAuthOptions({
  openPaths: ['/is-username-available', '/update-user', '/username-change-status'],
  appName: 'Example',
  siteUrl: SITE,
  settings: authSettings({ E2E: '1' }),
  database: db,
  admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
  takenUsernames: async () => new Set(),
  usernameFallback: 'member',
  usernameChanges: {},
})
const auth = betterAuth(options)
const tokens = new Map<Person, string>()
const ids = new Map<Person, string>()

const post = (path: string, body: unknown, token?: string) =>
  auth.handler(
    new Request(`${SITE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  )
const change = async (who: Person, username: string) => (await post('/update-user', { username }, tokens.get(who))).status

type Row = { username: string; userId: string; until: string }
const holds = () => db.query<Row, []>('SELECT username, userId, until FROM usernameHold').all()
const names = () => db.query<{ id: string; username: string }, []>('SELECT id, username FROM user').all()
/** No name is used by one person while another holds it. */
const nobodyTookAHeldName = (at: number) => {
  const users = names()
  for (const hold of holds())
    if (Date.parse(hold.until) > at)
      expect(
        users.filter(({ id, username }) => username === hold.username && id !== hold.userId),
        hold.username,
      ).toEqual([])
}

function begin() {
  setSystemTime(new Date(START))
  db.run('DELETE FROM usernameHold')
  // Two steps: names are unique
  for (const who of PEOPLE) db.run('UPDATE user SET username = ? WHERE id = ?', [`${who}-0`, ids.get(who) ?? ''])
  for (const who of PEOPLE) db.run('UPDATE user SET username = ?, displayUsername = ? WHERE id = ?', [who, who, ids.get(who) ?? ''])
}

beforeAll(async () => {
  await (await getMigrations(options)).runMigrations()
  for (const who of PEOPLE) {
    const answer = await post('/sign-up/email', {
      name: who,
      username: who,
      email: `${who}@example.com`,
      password: 'correct horse battery',
    })
    tokens.set(who, answer.headers.get('set-auth-token') ?? '')
    ids.set(who, db.query<{ id: string }, [string]>('SELECT id FROM user WHERE username = ?').get(who)?.id ?? '')
  }
  // The days go by, and they stay signed in
  db.run('UPDATE session SET expiresAt = ?', [new Date(START + 10_000 * DAY).toISOString()])
})
afterEach(() => {
  setSystemTime()
})

/** The rules in a few lines, to compare with. */
class Rules {
  now = START
  readonly has = new Map<Person, Name>(PEOPLE.map((who) => [who, who]))
  readonly held = new Map<Name, { by: Person; until: number }>()
  readonly changed = new Map<Person, number>()

  change(who: Person, name: Name): boolean {
    const old = this.has.get(who)
    if (!old || old === name) return true
    const hold = this.held.get(name)
    const mine = hold !== undefined && hold.until > this.now && hold.by === who
    if ([...this.has.values()].includes(name) || (hold && hold.until > this.now && !mine)) return false
    if (!mine && (this.changed.get(who) ?? -Infinity) + 30 * DAY > this.now) return false
    this.held.delete(name)
    this.held.set(old, { by: who, until: this.now + 30 * DAY })
    this.changed.set(who, this.now)
    this.has.set(who, name)
    return true
  }
}

const step = fc.oneof(
  { weight: 4, arbitrary: fc.record({ who: fc.constantFrom(...PEOPLE), name: fc.constantFrom(...NAMES) }) },
  { weight: 1, arbitrary: fc.record({ days: fc.constantFrom(1, 15, 29, 30, 31) }) },
)

describe('usernames, in any order', () => {
  test('a name is held before it is free, so nobody can come in between', async () => {
    begin()
    // The database looks at the very moment a name is left
    db.run('CREATE TABLE unheld (username TEXT)')
    db.run(`CREATE TRIGGER left_name AFTER UPDATE OF username ON user WHEN OLD.username <> NEW.username
      AND NOT EXISTS (SELECT 1 FROM usernameHold WHERE username = OLD.username AND userId = OLD.id)
      BEGIN INSERT INTO unheld VALUES (OLD.username); END`)
    expect(await change('ana', 'dora')).toBe(200)
    expect(db.query('SELECT * FROM unheld').all()).toEqual([])
    db.run('DROP TRIGGER left_name')
  })

  test('a change that fails at the last moment leaves the person free to change', async () => {
    begin()
    db.run("CREATE TRIGGER broken BEFORE UPDATE OF username ON user BEGIN SELECT RAISE(ABORT, 'disk full'); END")
    expect(await change('ana', 'dora')).not.toBe(200)
    db.run('DROP TRIGGER broken')
    expect(await change('ana', 'dora')).toBe(200)
    expect(await change('ana', 'elif')).toBe(400)
  })

  test('each change is allowed or refused as the rules say, and a held name stays its owner’s', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 14 }), async (steps) => {
        begin()
        const rules = new Rules()
        for (const one of steps) {
          if ('days' in one) {
            rules.now += one.days * DAY
            setSystemTime(new Date(rules.now))
            continue
          }
          expect((await change(one.who, one.name)) === 200, `${one.who} → ${one.name}`).toBe(rules.change(one.who, one.name))
          for (const who of PEOPLE) expect(names().find(({ id }) => id === ids.get(who))?.username).toBe(rules.has.get(who) ?? '')
          nobodyTookAHeldName(rules.now)
        }
      }),
      { numRuns: 60 },
    )
  }, 60_000)

  test('changes at the same moment: a name that is being left is never someone else’s', async () => {
    const together = fc.uniqueArray(fc.record({ who: fc.constantFrom(...PEOPLE), name: fc.constantFrom(...NAMES), wait: fc.nat(12) }), {
      selector: ({ who }) => who,
      minLength: 2,
    })
    await fc.assert(
      fc.asyncProperty(together, async (changes) => {
        begin()
        await Promise.all(
          changes.map(async ({ who, name, wait }) => {
            for (let i = 0; i < wait; i++) await Promise.resolve()
            await change(who, name)
          }),
        )
        nobodyTookAHeldName(START)
        expect(new Set(names().map(({ username }) => username)).size).toBe(PEOPLE.length)
      }),
      { numRuns: 150 },
    )
  }, 60_000)
})
