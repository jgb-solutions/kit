/**
 * Usernames under any order of changes, with a real Better Auth on an in-memory database: three people, four names, days that go by.
 * A name someone holds is never given to someone else, also when two changes run at the same moment.
 */
import { Database } from 'bun:sqlite'
import { AsyncLocalStorage } from 'node:async_hooks'
import { afterEach, describe, expect, setSystemTime, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import * as fc from 'fast-check'
import { authSettings, standardAuthOptions } from '../auth'
import type { UsernameChangeOptions } from './usernames'

const SITE = 'http://localhost:3000'
const DAY = 86_400_000
const START = Date.now()
const PEOPLE = ['ana', 'bob', 'cleo'] as const
const NAMES = ['ana', 'bob', 'cleo', 'dora', 'elif'] as const
type Person = (typeof PEOPLE)[number]
type Name = (typeof NAMES)[number]

const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }

/** A site of its own: three people signed in, and a database as slow as asked. */
async function site(usernameChanges: UsernameChangeOptions = {}, refuses: (username: unknown) => boolean = () => false) {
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
    usernameChanges,
  })
  // An app's own rule, asked after the kit's
  options.plugins.push({
    id: 'app-rule',
    init: () => ({
      options: {
        databaseHooks: {
          user: { update: { before: async (user: Record<string, unknown>) => (refuses(user.username) ? false : undefined) } },
        },
      },
    }),
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth(options)
  const post = (path: string, body: unknown, token?: string) =>
    auth.handler(
      new Request(`${SITE}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE, ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      }),
    )
  const tokens = new Map<Person, string>()
  const ids = new Map<Person, string>()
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

  // The database looks at the very moment a name changes: was it held for the one who leaves it, was it somebody else's
  db.run('CREATE TABLE wrong (what TEXT, userId TEXT)')
  db.run(`CREATE TRIGGER left_name AFTER UPDATE OF username ON user WHEN OLD.username <> NEW.username
    AND NOT EXISTS (SELECT 1 FROM usernameHold WHERE username = OLD.username)
    BEGIN INSERT INTO wrong VALUES ('free: ' || OLD.username, OLD.id); END`)
  db.run(`CREATE TRIGGER took_name AFTER UPDATE OF username ON user WHEN OLD.username <> NEW.username AND EXISTS
    (SELECT 1 FROM usernameHold WHERE username = NEW.username AND userId <> NEW.id AND until > '${new Date(START).toISOString()}')
    BEGIN INSERT INTO wrong VALUES ('held: ' || NEW.username, NEW.id); END`)

  return {
    db,
    ids,
    /** The server stops before this question to the database, and none of its later ones arrive. Gives how many it asked before. */
    async stopAt(step: number) {
      const { adapter } = await auth.$context
      let asked = 0
      const back: (() => void)[] = []
      for (const name of ['findOne', 'findMany', 'create', 'update', 'updateMany', 'deleteMany', 'delete', 'count'] as const) {
        const real: (...args: never[]) => Promise<unknown> = adapter[name]
        Object.assign(adapter, {
          [name]: async (...args: never[]) => {
            if (asked++ >= step) throw new Error('stopped')
            return real(...args)
          },
        })
        back.push(() => void Object.assign(adapter, { [name]: real }))
      }
      return () => {
        for (const one of back) one()
        return asked
      }
    },
    /** Each question to the database takes a moment, another each time: requests come in between each other. */
    async slow() {
      const { adapter } = await auth.$context
      const wait = () => Bun.sleep(Math.random() * 2)
      for (const name of ['findOne', 'findMany', 'create', 'update', 'updateMany', 'deleteMany'] as const) {
        const real: (...args: never[]) => Promise<unknown> = adapter[name]
        Object.assign(adapter, {
          [name]: async (...args: never[]) => {
            await wait()
            const answer = await real(...args)
            await wait()
            return answer
          },
        })
      }
    },
    /**
     * Requests at the same moment, in an order that is chosen: one goes on at a time, until just before its next write to the database.
     * What it read by then can be old when it writes, which is where such faults are. `turns` says whose turn it is, so an order that
     * fails can be played again.
     */
    async inTurns(): Promise<(requests: (() => Promise<number>)[], turns: readonly number[]) => Promise<number[]>> {
      const { adapter } = await auth.$context
      type Request = { waiting: (() => void)[]; done: boolean; arrived: () => void }
      const request = new AsyncLocalStorage<Request>()
      for (const name of ['create', 'update', 'updateMany', 'deleteMany', 'delete'] as const) {
        const real: (...args: never[]) => Promise<unknown> = adapter[name]
        Object.assign(adapter, {
          [name]: async (...args: never[]) => {
            const mine = request.getStore()
            if (mine)
              await new Promise<void>((goOn) => {
                mine.waiting.push(goOn)
                mine.arrived()
              })
            return real(...args)
          },
        })
      }
      /** Lets one request go on until its next write, or its end. */
      const goOn = (one: Request, start: () => void) =>
        new Promise<void>((resolve) => {
          one.arrived = resolve
          start()
          if (one.waiting.length > 0) resolve()
        })
      return async (requests, turns) => {
        const all: Request[] = []
        const answers: Promise<number>[] = []
        for (const send of requests) {
          const one: Request = { waiting: [], done: false, arrived: () => {} }
          all.push(one)
          // It waits before it begins too
          const begun = new Promise<void>((begin) => one.waiting.push(begin))
          answers.push(
            begun
              .then(() => request.run(one, send))
              .finally(() => {
                one.done = true
                one.arrived()
              }),
          )
        }
        const turn = async (one: Request) => {
          const next = one.waiting.shift()
          if (next && !one.done) await goOn(one, next)
        }
        for (const who of turns) {
          const one = all[who]
          if (one) await turn(one)
        }
        for (const one of all) while (!one.done) await turn(one)
        return Promise.all(answers)
      }
    },
    begin() {
      setSystemTime(new Date(START))
      // Two steps: names are unique
      for (const who of PEOPLE) db.run('UPDATE user SET username = ? WHERE id = ?', [`${who}-0`, ids.get(who) ?? ''])
      for (const who of PEOPLE) db.run('UPDATE user SET username = ?, displayUsername = ? WHERE id = ?', [who, who, ids.get(who) ?? ''])
      db.run('DELETE FROM usernameHold')
      db.run('DELETE FROM wrong')
    },
    edit: async (who: Person, body: Record<string, string>) => (await post('/update-user', body, tokens.get(who))).status,
    signUp: async (username: string) =>
      (await post('/sign-up/email', { name: 'x', username, email: `${username}-x@example.com`, password: 'correct horse battery' })).status,
    nameOf: (who: Person) =>
      db.query<{ username: string }, [string]>('SELECT username FROM user WHERE id = ?').get(ids.get(who) ?? '')?.username,
    /** What an admin does, or another path than ours. */
    rename: (who: Person, username: string) => db.run('UPDATE user SET username = ? WHERE id = ?', [username, ids.get(who) ?? '']),
    wrong: () => db.query<{ what: string; userId: string }, []>('SELECT what, userId FROM wrong').all(),
  }
}

afterEach(() => {
  setSystemTime()
})

/** The rules in a few lines, to compare with. */
class Rules {
  now = START
  constructor(
    readonly holdDays = 30,
    readonly everyDays = 30,
  ) {}
  readonly has = new Map<Person, Name>(PEOPLE.map((who) => [who, who]))
  /** A name has one: once a hold is over, the next to take the name replaces it, and with it the day of that change. */
  readonly held = new Map<Name, { by: Person; at: number; until: number }>()

  change(who: Person, name: Name): boolean {
    const old = this.has.get(who)
    if (!old || old === name) return true
    const hold = this.held.get(name)
    const mine = hold !== undefined && hold.until > this.now && hold.by === who
    if ([...this.has.values()].includes(name) || (hold && hold.until > this.now && !mine)) return false
    if (!mine && [...this.held.values()].some(({ by, at }) => by === who && at + this.everyDays * DAY > this.now)) return false
    this.held.delete(name)
    this.held.set(old, { by: who, at: this.now, until: this.now + this.holdDays * DAY })
    this.has.set(who, name)
    return true
  }
}

const step = fc.oneof(
  { weight: 5, arbitrary: fc.record({ who: fc.constantFrom(...PEOPLE), name: fc.constantFrom(...NAMES) }) },
  // Their display name, which changes nothing about usernames
  { weight: 2, arbitrary: fc.record({ who: fc.constantFrom(...PEOPLE), display: fc.constantFrom('Ana K', 'Bobby') }) },
  { weight: 2, arbitrary: fc.record({ days: fc.constantFrom(1, 7, 15, 29, 30, 31) }) },
)

describe('usernames, in any order', () => {
  test.each([
    { holdDays: 30, changeEveryDays: 30 },
    { holdDays: 7, changeEveryDays: 30 },
    { holdDays: 30, changeEveryDays: 7 },
    { holdDays: 0, changeEveryDays: 30 },
    { holdDays: 30, changeEveryDays: 0 },
  ])(
    'each change is allowed or refused as the rules say: %o',
    async (days) => {
      const { begin, edit, nameOf, wrong } = await site(days)
      await fc.assert(
        fc.asyncProperty(fc.array(step, { maxLength: 14 }), async (steps) => {
          begin()
          const rules = new Rules(days.holdDays, days.changeEveryDays)
          for (const one of steps) {
            if ('days' in one) {
              rules.now += one.days * DAY
              setSystemTime(new Date(rules.now))
            } else if ('display' in one) expect(await edit(one.who, { name: one.display })).toBe(200)
            else
              expect((await edit(one.who, { username: one.name })) === 200, `${one.who} → ${one.name}`).toBe(
                rules.change(one.who, one.name),
              )
            for (const who of PEOPLE) expect(nameOf(who)).toBe(rules.has.get(who) ?? '')
          }
          expect(wrong().filter(({ what }) => what.startsWith('free'))).toEqual([])
        }),
        { numRuns: 40 },
      )
    },
    60_000,
  )

  test('changes at the same moment: a name is held before it is free, and a held one is never someone else’s', async () => {
    // Without the monthly limit there are more ways to come in between
    const { begin, edit, ids, slow, wrong } = await site({ changeEveryDays: 0 })
    await slow()
    const together = fc.array(fc.record({ who: fc.constantFrom(...PEOPLE), name: fc.constantFrom(...NAMES), wait: fc.nat(25) }), {
      minLength: 2,
      maxLength: 6,
    })
    await fc.assert(
      fc.asyncProperty(together, async (changes) => {
        begin()
        const answers = await Promise.all(
          changes.map(async ({ who, name, wait }) => {
            await Bun.sleep(wait)
            return edit(who, { username: name })
          }),
        )
        // Several changes one person sends at once can cross, back to the first name too: a name can then be unheld for a moment
        const several = new Set(PEOPLE.filter((one) => changes.filter(({ who }) => who === one).length > 1).map((who) => ids.get(who)))
        expect(wrong().filter(({ what, userId }) => !(what.startsWith('free: ') && several.has(userId)))).toEqual([])
        // Refused or done: never an error of ours
        expect(answers.filter((status) => status !== 200 && status !== 400)).toEqual([])
      }),
      { numRuns: 120, endOnFailure: true },
    )
  }, 120_000)
})

describe('changes at the same moment, in whatever order the database hears them', () => {
  /** More of them by hand: `TURNS_RUNS=100000 bun test … --timeout 600000`. */
  const numRuns = Number(process.env.TURNS_RUNS ?? 1500)
  const order = fc.array(fc.nat(2), { minLength: 22, maxLength: 27 })

  test('one person sends three: each is done or refused, never an error', async () => {
    const { begin, edit, inTurns } = await site({ changeEveryDays: 0 })
    const play = await inTurns()
    let done = 0
    await fc.assert(
      fc.asyncProperty(order, async (turns) => {
        begin()
        const answers = await play(
          (['dora', 'elif', 'dora'] as const).map((username) => () => edit('ana', { username })),
          turns,
        )
        done += answers.filter((status) => status === 200).length
        expect(answers.filter((status) => status !== 200 && status !== 400)).toEqual([])
      }),
      {
        numRuns,
        // Orders that were errors until 2026-12: a name's hold was removed by one change and saved by the two others
        examples: [
          [[1, 1, 1, 1, 1, 0, 0, 0, 1, 2, 2, 0, 1, 0, 2, 0, 2]],
          [[2, 2, 2, 2, 2, 2, 1, 1, 2, 1, 1, 0, 1, 0, 0, 0, 1, 0, 1]],
          [[0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 1, 2]],
          [[1, 1, 1, 1, 0, 2, 0, 0, 1, 1, 0, 2, 2]],
        ],
      },
    )
    // Not all refused: one in each at least, on average
    expect(done).toBeGreaterThan(numRuns)
  }, 600_000)

  test.each([0, 30])(
    'anybody, any names, old holds in the way, a change every %d days: never an error, never somebody else’s name',
    async (changeEveryDays) => {
      const { begin, db, edit, ids, inTurns, wrong } = await site({ changeEveryDays })
      const play = await inTurns()
      const changes = fc.array(fc.record({ who: fc.constantFrom('ana', 'ana', 'bob'), name: fc.constantFrom(...NAMES) }), {
        minLength: 3,
        maxLength: 3,
      })
      await fc.assert(
        fc.asyncProperty(changes, order, fc.subarray([...NAMES]), async (changes, turns, old) => {
          begin()
          // Cleo's, over but still counted
          for (const name of old)
            db.run('INSERT INTO usernameHold (id, username, userId, changedAt, until) VALUES (?, ?, ?, ?, ?)', [
              name,
              name,
              ids.get('cleo') ?? '',
              new Date(START - 8 * DAY).toISOString(),
              new Date(START - DAY).toISOString(),
            ])
          const answers = await play(
            changes.map(
              ({ who, name }) =>
                () =>
                  edit(who, { username: name }),
            ),
            turns,
          )
          expect(answers.filter((status) => status !== 200 && status !== 400)).toEqual([])
          // An old one is over: it only goes on for the moment of the change
          const over = new Set(old.map((name) => `held: ${name}`))
          expect(wrong().filter(({ what }) => what.startsWith('held') && !over.has(what))).toEqual([])
        }),
        { numRuns },
      )
    },
    600_000,
  )
})

describe('a change that fails at the last moment', () => {
  const failed = async () => {
    const all = await site()
    all.begin()
    all.db.run("CREATE TRIGGER broken BEFORE UPDATE OF username ON user BEGIN SELECT RAISE(ABORT, 'disk full'); END")
    expect(await all.edit('ana', { username: 'dora' })).toBe(500)
    all.db.run('DROP TRIGGER broken')
    return all
  }

  test('doesn’t count as the month’s change', async () => {
    const { edit } = await failed()
    expect(await edit('ana', { username: 'dora' })).toBe(200)
    expect(await edit('ana', { username: 'elif' })).toBe(400)
  })

  test('keeps the new name for a minute, and the one they had for its owner, whatever happens to the account', async () => {
    const { edit, rename } = await failed()
    rename('ana', 'zed')
    expect(await edit('cleo', { username: 'dora' })).toBe(400)
    setSystemTime(new Date(START + 61_000))
    expect(await edit('bob', { username: 'ana' })).toBe(400)
    expect(await edit('cleo', { username: 'dora' })).toBe(200)
    expect(await edit('ana', { username: 'elif' })).toBe(200)
    setSystemTime(new Date(START + 31 * DAY))
    expect(await edit('bob', { username: 'ana' })).toBe(200)
  })
})

describe('a server that stops halfway', () => {
  test.each([
    { holdDays: 30, changeEveryDays: 30 },
    { holdDays: 7, changeEveryDays: 30 },
    { holdDays: 30, changeEveryDays: 0 },
  ])(
    'before any step: the name they leave is never free, and they are never stopped by their own hold: %o',
    async (days) => {
      let [before, after] = [0, 0]
      for (let step = 0, done = false; !done; step++) {
        // What they do next: keep the name, take the old one back, or change (again)
        for (const next of ['keep', 'back', 'again'] as const) {
          const { begin, db, edit, ids, nameOf, signUp, stopAt, wrong } = await site(days)
          begin()
          const goOn = await stopAt(step)
          const status = await edit('ana', { username: 'dora' })
          done = goOn() < step
          const label = `step ${step}, ${next}`
          const now = nameOf('ana')
          if (status !== 200) now === 'ana' ? before++ : after++
          expect(wrong(), label).toEqual([])
          // Later than any claim
          setSystemTime(new Date(START + 2 * 60_000))
          for (const status of [await edit('bob', { username: 'ana' }), await signUp('ana')]) expect(status, label).toBe(400)
          if (now === 'ana') {
            expect(await signUp('dora'), label).toBe(200)
            if (next === 'keep') expect(await edit('ana', { username: 'Ana' }), label).toBe(200)
            if (next !== 'keep') expect(await edit('ana', { username: 'elif' }), label).toBe(200)
            if (next === 'back') expect(await edit('ana', { username: 'ana' }), label).toBe(200)
          } else {
            if (next === 'back') expect(await edit('ana', { username: 'ana' }), label).toBe(200)
            // Only a change that was finished counts as the month's
            const last = db.query("SELECT 1 FROM usernameHold WHERE userId = ? AND changedAt > '1971-01-01'").all(ids.get('ana') ?? '')
            if (next === 'again')
              expect(await edit('ana', { username: 'elif' }), label).toBe(last.length > 0 && days.changeEveryDays > 0 ? 400 : 200)
            setSystemTime(new Date(START + (days.holdDays - 1) * DAY))
            if (next === 'keep') expect(await edit('bob', { username: 'ana' }), label).toBe(400)
            setSystemTime(new Date(START + (days.holdDays + 1) * DAY))
            if (next === 'keep') expect(await edit('bob', { username: 'ana' }), label).toBe(200)
          }
        }
      }
      expect(before).toBeGreaterThan(0)
      expect(after).toBeGreaterThan(0)
    },
    60_000,
  )
})

test('a change that stopped halfway doesn’t stop the person an admin gave the name to', async () => {
  const { begin, edit, nameOf, rename, stopAt } = await site()
  for (let step = 0, left = false; !left; step++) {
    begin()
    const goOn = await stopAt(step)
    await edit('ana', { username: 'dora' })
    goOn()
    left = nameOf('ana') === 'dora'
  }
  rename('bob', 'ana')
  setSystemTime(new Date(START + 61_000))
  expect(await edit('bob', { username: 'elif' })).toBe(200)
  expect(await edit('cleo', { username: 'ana' })).toBe(400)
})

test('a change the app refuses after all is undone: the hold on the name they keep is over in a minute', async () => {
  const { begin, db, edit, nameOf, rename } = await site({}, (username) => username === 'dora')
  begin()
  await edit('ana', { username: 'dora' })
  expect(nameOf('ana')).toBe('ana')
  const longest = db.query<{ until: string }, []>('SELECT max(until) AS until FROM usernameHold').get()?.until ?? ''
  expect(new Date(longest).getTime()).toBeLessThanOrEqual(START + 60_000)
  setSystemTime(new Date(START + 61_000))
  rename('ana', 'zed')
  expect(await edit('bob', { username: 'ana' })).toBe(200)
  expect(await edit('ana', { username: 'elif' })).toBe(200)
})

test('after a change the app refused, another name is theirs at once', async () => {
  const { begin, edit } = await site({}, (username) => username === 'dora')
  begin()
  await edit('ana', { username: 'dora' })
  expect(await edit('ana', { username: 'elif' })).toBe(200)
})

describe('changes that fail on purpose', () => {
  /** The database refuses the change after both names are claimed. */
  const failing = async (options?: UsernameChangeOptions) => {
    const all = await site(options)
    all.begin()
    const breaks = (on: boolean) =>
      all.db.run(
        on ? "CREATE TRIGGER broken BEFORE UPDATE OF username ON user BEGIN SELECT RAISE(ABORT, 'no'); END" : 'DROP TRIGGER broken',
      )
    return { ...all, breaks }
  }

  test('keep two names from others at most, one after the other or all at once', async () => {
    for (const atOnce of [false, true]) {
      const { breaks, db, edit } = await failing()
      breaks(true)
      const names = Array.from({ length: 8 }, (_, i) => `name-${i}`.replace('-', ''))
      if (atOnce) await Promise.all(names.map((username) => edit('bob', { username })))
      else for (const username of names) await edit('bob', { username })
      const claimed = db.query<{ username: string }, []>("SELECT username FROM usernameHold WHERE username <> 'bob'").all()
      expect(claimed.length).toBeLessThanOrEqual(2)
    }
  })

  test('leave a second try to a person whose first one failed', async () => {
    const { breaks, edit } = await failing()
    breaks(true)
    const answers = [
      await edit('bob', { username: 'dora' }),
      await edit('bob', { username: 'elif' }),
      await edit('bob', { username: 'fred' }),
    ]
    expect(answers).toEqual([500, 500, 400])
  })

  test('don’t end somebody else’s wait', async () => {
    const { breaks, edit } = await failing({ holdDays: 7, changeEveryDays: 30 })
    expect(await edit('ana', { username: 'dora' })).toBe(200)
    setSystemTime(new Date(START + 8 * DAY))
    breaks(true)
    expect(await edit('bob', { username: 'ana' })).toBe(500)
    breaks(false)
    expect(await edit('ana', { username: 'elif' })).toBe(400)
  })

  test('lock nobody out, however long the wait is', async () => {
    for (const changeEveryDays of [36_500, Infinity]) {
      const { breaks, edit } = await failing({ changeEveryDays })
      breaks(true)
      expect(await edit('ana', { username: 'dora' })).toBe(500)
      breaks(false)
      expect(await edit('ana', { username: 'dora' })).toBe(200)
      expect(await edit('ana', { username: 'elif' })).toBe(400)
    }
  })
})

describe('a name whose hold is over', () => {
  test.each([
    { holdDays: 30, changeEveryDays: 30 },
    { holdDays: 7, changeEveryDays: 30 },
    { holdDays: 0, changeEveryDays: 30 },
  ])('two people want it at once: one gets it, the other hears that it is taken: %o', async (days) => {
    const { begin, edit, slow } = await site(days)
    await slow()
    for (let i = 0; i < 25; i++) {
      begin()
      expect(await edit('ana', { username: 'dora' })).toBe(200)
      setSystemTime(new Date(START + (days.holdDays + 1) * DAY))
      const answers = await Promise.all([edit('bob', { username: 'ana' }), edit('cleo', { username: 'ana' })])
      expect(answers.sort()).toEqual([200, 400])
    }
  })

  test.each([
    { holdDays: 30, changeEveryDays: 30, day: 31 },
    { holdDays: 7, changeEveryDays: 30, day: 8 },
  ])('whoever leaves it has it held like any other: %o', async ({ day, ...days }) => {
    const { begin, db, edit, ids, rename, wrong } = await site(days)
    begin()
    expect(await edit('ana', { username: 'dora' })).toBe(200)
    setSystemTime(new Date(START + day * DAY))
    // As a sign-up does: the old row stays
    rename('bob', 'ana')
    db.run('DELETE FROM wrong')
    expect(await edit('bob', { username: 'elif' })).toBe(200)
    expect(wrong()).toEqual([])
    expect(db.query("SELECT userId FROM usernameHold WHERE username = 'ana'").all()).toEqual([{ userId: ids.get('bob') }])
    expect(await edit('cleo', { username: 'ana' })).toBe(400)
  })
})

test('a change that takes more than a minute still holds the name and counts', async () => {
  const { begin, db, edit, ids } = await site()
  begin()
  // The claims are over by the time the change is done
  db.run(`CREATE TRIGGER late AFTER UPDATE OF username ON user BEGIN
    UPDATE usernameHold SET until = '${new Date(START - DAY).toISOString()}'; END`)
  expect(await edit('ana', { username: 'dora' })).toBe(200)
  db.run('DROP TRIGGER late')
  expect(db.query('SELECT username, userId FROM usernameHold').all()).toEqual([{ username: 'ana', userId: ids.get('ana') }])
  expect(await edit('bob', { username: 'ana' })).toBe(400)
  expect(await edit('ana', { username: 'elif' })).toBe(400)
})

test('a name somebody gets between the two checks is taken, not an error', async () => {
  const { begin, db, edit, ids, nameOf } = await site()
  begin()
  db.run(`CREATE TRIGGER first AFTER INSERT ON usernameHold WHEN NEW.username = 'dora'
    BEGIN UPDATE user SET username = 'dora' WHERE id = '${ids.get('bob')}'; END`)
  expect(await edit('ana', { username: 'dora' })).toBe(400)
  expect(nameOf('ana')).toBe('ana')
})

test('a name an admin gave to somebody else stays held for the one who left it', async () => {
  const { begin, edit, rename, signUp } = await site()
  begin()
  expect(await edit('ana', { username: 'dora' })).toBe(200)
  rename('bob', 'ana')
  expect(await edit('bob', { name: 'Bobby' })).toBe(200)
  expect(await edit('bob', { username: 'elif' })).toBe(200)
  expect(await signUp('ana')).toBe(400)
  expect(await edit('cleo', { username: 'ana' })).toBe(400)
  expect(await edit('ana', { username: 'ana' })).toBe(200)
})
