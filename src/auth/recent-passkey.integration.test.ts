/**
 * A forgotten password and a passkey, on a real Better Auth and an in-memory bun:sqlite database, with real
 * passkeys: the test plays the device (it makes the keys and signs). Each rule in recent-passkey.ts has a test.
 */
import { Database } from 'bun:sqlite'
import { describe, expect, spyOn, test } from 'bun:test'
import { inspect } from 'node:util'
import { betterAuth } from 'better-auth'
import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { getMigrations } from 'better-auth/db/migration'
import { createAccessControl } from 'better-auth/plugins/access'
import { adminAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access'
import { DrizzleQueryError } from 'drizzle-orm'
import { authSettings, memoryRateLimit, standardAuthOptions } from '../auth'
import { defineRoles, PASSKEY_CODES } from './rules'
import { authServer } from './server'

const SITE = 'http://localhost:3000'
const OLD = 'correct horse battery'
const NEW = 'a brand new password'
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const { roleOf, canOpenAdmin } = defineRoles({ roles: ['user', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })
const ac = createAccessControl({ ...defaultStatements })
const roles = { user: ac.newRole({ ...userAc.statements }), admin: ac.newRole({ ...adminAc.statements }) }

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url')
const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
const utf8 = (text: string) => new TextEncoder().encode(text)
const join = (...parts: (Uint8Array | number[])[]) => Uint8Array.from(parts.flatMap((part) => [...part]))

/** An ECDSA signature as passkeys send it (DER), from WebCrypto's two raw numbers. */
function der(raw: Uint8Array) {
  const number = (bytes: Uint8Array) => {
    let start = 0
    while (start < 31 && bytes[start] === 0) start++
    const short = [...bytes.slice(start)]
    const signed = short[0]! >= 0x80 ? [0, ...short] : short
    return [2, signed.length, ...signed]
  }
  const body = [...number(raw.slice(0, 32)), ...number(raw.slice(32))]
  return Uint8Array.from([0x30, body.length, ...body])
}

/** One passkey, on a device that checks the person unless told not to. */
async function device(copyOf?: string) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey)
  const id = copyOf ? Uint8Array.from(Buffer.from(copyOf, 'base64url')) : crypto.getRandomValues(new Uint8Array(16))
  const coordinate = (value: string | undefined) => Uint8Array.from(Buffer.from(value ?? '', 'base64url'))
  const cose = join([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32], coordinate(jwk.x), [0x22, 0x58, 32], coordinate(jwk.y))
  const site = await sha256(utf8('localhost'))
  const said = (type: string, challenge: string) => utf8(JSON.stringify({ type, challenge, origin: SITE, crossOrigin: false }))
  const common = { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {} }
  return {
    id: b64(id),
    /** `named`: the identifier beside the signed answer, when it isn't the same one. */
    make(challenge: string, named = b64(id)) {
      const data = join(site, [0x45], [0, 0, 0, 0], new Uint8Array(16), [0, id.length], id, cose)
      // CBOR: { fmt: 'none', attStmt: {}, authData: data }
      const attestation = join(
        [0xa3, 0x63],
        utf8('fmt'),
        [0x64],
        utf8('none'),
        [0x67],
        utf8('attStmt'),
        [0xa0, 0x68],
        utf8('authData'),
        [0x58, data.length],
        data,
      )
      return {
        ...common,
        id: named,
        rawId: named,
        response: {
          clientDataJSON: b64(said('webauthn.create', challenge)),
          attestationObject: b64(attestation),
          transports: ['internal'],
        },
      }
    },
    async sign(challenge: string, checked = true) {
      const data = join(site, [checked ? 0x05 : 0x01], [0, 0, 0, 0])
      const client = said('webauthn.get', challenge)
      const raw = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, join(data, await sha256(client)))
      return {
        ...common,
        response: { clientDataJSON: b64(client), authenticatorData: b64(data), signature: b64(der(new Uint8Array(raw))) },
      }
    },
  }
}
type Device = Awaited<ReturnType<typeof device>>

async function setup(app: Record<string, unknown> = {}) {
  const db = new Database(':memory:')
  const options = standardAuthOptions({
    // The second lock: what each address does if an app opens it.
    openPaths: ['/delete-user', '/unlink-account', '/passkey/new-password', '/passkey/recent-sign-in', '/passkey/delete-passkey'],
    appName: 'Example',
    siteUrl: SITE,
    settings: authSettings({ E2E: '1' }),
    database: db,
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] },
    takenUsernames: async () => new Set<string>(),
    usernameFallback: 'member',
    beforeDeleteUser: async () => {},
  })
  await (await getMigrations(options)).runMigrations()
  const auth = betterAuth({ ...options, ...app })

  /** A browser with its own cookies. */
  function browser() {
    const jar = new Map<string, string>()
    const headers = () => new Headers({ origin: SITE, cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') })
    const accounts = authServer({ auth, headers, roleOf, canOpenAdmin, rateLimit: { storage: memoryRateLimit() } })
    async function http(path: string, body?: unknown) {
      const sent = headers()
      if (body !== undefined) sent.set('content-type', 'application/json')
      const response = await auth.handler(
        new Request(`${SITE}/api/auth${path}`, {
          method: body === undefined ? 'GET' : 'POST',
          headers: sent,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      for (const cookie of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? []
        if (name && value) jar.set(name, value)
        else if (name) jar.delete(name)
      }
      return { status: response.status, body: (await response.json()) as Record<string, unknown> | null }
    }
    const cookie = () => headers().get('cookie') ?? ''
    return {
      accounts,
      http,
      cookie,
      token: () => jar.get('better-auth.session_token') ?? '',
      signIn: async (password = OLD) => (await http('/sign-in/username', { username: 'ana', password })).status,
      async addPasskey(on: Device, extra: Record<string, unknown> = {}) {
        const { body } = await http('/passkey/generate-register-options')
        expect(await http('/passkey/verify-registration', { response: on.make(String(body?.challenge)), ...extra })).toMatchObject({
          status: 200,
        })
      },
      async usePasskey(on: Device, checked = true) {
        const { body } = await http('/passkey/generate-authenticate-options')
        expect(await http('/passkey/verify-authentication', { response: await on.sign(String(body?.challenge), checked) })).toMatchObject({
          status: 200,
        })
      },
    }
  }
  const users = () => db.query<{ n: number }, []>('select count(*) as n from user').get()?.n

  /** Ana's account, a month old, with a passkey as old as it, and nobody signed in. */
  async function ana() {
    const first = browser()
    expect(await first.accounts.signUp({ username: 'ana', password: OLD })).toEqual({ ok: true })
    expect(await first.signIn()).toBe(200)
    const phone = await device()
    await first.addPasskey(phone)
    const past = new Date(Date.now() - 30 * DAY).toISOString()
    db.run('update user set createdAt = ?', [past])
    db.run('update passkey set createdAt = ?', [past])
    db.run('delete from session')
    return phone
  }
  return { db, auth, browser, users, ana }
}

const refused = (code: string) => ({ ok: false, code })

describe('a forgotten password, with a passkey', () => {
  test('a new password once, without the old one: other devices are signed out, this one stays', async () => {
    const { browser, ana } = await setup()
    const phone = await ana()
    const other = browser()
    await other.signIn()
    const me = browser()
    await me.usePasskey(phone)
    expect(await me.accounts.recentPasskey()).toEqual({ recent: true })
    expect(await me.accounts.newPassword({ newPassword: 'short' })).toEqual(refused('PASSWORD_TOO_SHORT'))
    expect(await me.accounts.newPassword({ newPassword: 'x'.repeat(129) })).toEqual(refused('PASSWORD_TOO_LONG'))
    expect(await me.accounts.newPassword({ newPassword: NEW })).toEqual({ ok: true })

    expect(await me.accounts.viewer({ fresh: true })).toMatchObject({ username: 'ana' })
    expect(await other.accounts.viewer({ fresh: true })).toBeNull()
    expect(await browser().signIn(OLD)).toBe(401)
    expect(await browser().signIn(NEW)).toBe(200)
    // Spent: neither a second password nor a deletion.
    expect(await me.accounts.newPassword({ newPassword: 'yet another password' })).toEqual(refused(PASSKEY_CODES.required))
    expect(await me.accounts.deleteOwnAccount({})).toEqual(refused('INVALID_PASSWORD'))
  })

  test('two new passwords at the same time: one wins', async () => {
    const { browser, ana } = await setup()
    const phone = await ana()
    const me = browser()
    await me.usePasskey(phone)
    const answers = await Promise.all([NEW, 'yet another password'].map((newPassword) => me.accounts.newPassword({ newPassword })))
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1)
  })

  test('deletes the account, through the server functions and through /api/auth', async () => {
    for (const door of ['server', 'http'] as const) {
      const { browser, ana, users } = await setup()
      const phone = await ana()
      const me = browser()
      await me.usePasskey(phone)
      if (door === 'server') expect(await me.accounts.deleteOwnAccount({})).toEqual({ ok: true })
      else expect((await me.http('/delete-user', {})).status).toBe(200)
      expect(users()).toBe(0)
    }
  })

  test('a passkey added with the account counts from the first day', async () => {
    const { browser, db } = await setup()
    const me = browser()
    await me.accounts.signUp({ username: 'ana', password: OLD })
    await me.signIn()
    const phone = await device()
    await me.addPasskey(phone)
    db.run('update user set createdAt = ?', [new Date(Date.now() - 50 * MINUTE).toISOString()])
    await me.usePasskey(phone)
    expect(await me.accounts.recentPasskey()).toEqual({ recent: true })
  })
})

describe('when the password is still asked for', () => {
  /** Neither door sets a password or deletes the account. */
  async function nothingWorks(me: ReturnType<Awaited<ReturnType<typeof setup>>['browser']>, code: string) {
    expect(await me.accounts.recentPasskey()).toEqual({ recent: false, code })
    expect(await me.accounts.newPassword({ newPassword: NEW })).toEqual(refused(code))
    expect(await me.http('/passkey/new-password', { newPassword: NEW })).toMatchObject({ status: 401, body: { code } })
    expect(await me.accounts.deleteOwnAccount({})).toEqual(refused('INVALID_PASSWORD'))
    for (const body of [{}, { password: '' }])
      expect(await me.http('/delete-user', body)).toMatchObject({ status: 401, body: { code: 'INVALID_PASSWORD' } })
  }

  test('nobody signed in', async () => {
    const { browser, ana } = await setup()
    await ana()
    const nobody = browser()
    expect(await nobody.accounts.newPassword({ newPassword: NEW })).toEqual(refused('UNAUTHORIZED'))
    expect((await nobody.http('/passkey/new-password', { newPassword: NEW })).status).toBe(401)
    expect((await nobody.http('/passkey/recent-sign-in')).status).toBe(401)
    expect((await nobody.http('/delete-user', {})).status).toBe(401)
  })

  test('a session made with the password, even seconds ago', async () => {
    const { browser, ana, users } = await setup()
    await ana()
    const me = browser()
    await me.signIn()
    await nothingWorks(me, PASSKEY_CODES.required)
    expect(users()).toBe(1)
    // The password itself still works, through both doors.
    expect(await me.http('/delete-user', { password: 'not the password' })).toMatchObject({ status: 400 })
    expect((await me.http('/delete-user', { password: OLD })).status).toBe(200)
  })

  test('another session of the same account, while one has just used the passkey', async () => {
    const { browser, ana } = await setup()
    const phone = await ana()
    const older = browser()
    await older.signIn()
    await browser().usePasskey(phone)
    await nothingWorks(older, PASSKEY_CODES.required)
  })

  test('a passkey sign-in from more than 5 minutes ago', async () => {
    const { browser, ana, db } = await setup()
    const phone = await ana()
    const me = browser()
    await me.usePasskey(phone)
    db.run('update verification set expiresAt = ?', [new Date(Date.now() - 1000).toISOString()])
    await nothingWorks(me, PASSKEY_CODES.required)
  })

  test('a passkey added less than a week ago, and one added from it', async () => {
    const { browser, ana, db } = await setup()
    await ana()
    const visitor = browser()
    await visitor.signIn()
    const theirs = await device()
    await visitor.addPasskey(theirs)
    await visitor.usePasskey(theirs)
    await nothingWorks(visitor, PASSKEY_CODES.tooNew)
    // Nor through a second passkey added from that sign-in, nor with a session made while adding one.
    const second = await device()
    await visitor.addPasskey(second, { createSession: true })
    await nothingWorks(visitor, PASSKEY_CODES.tooNew)
    await visitor.usePasskey(second)
    await nothingWorks(visitor, PASSKEY_CODES.tooNew)
    // One minute short of the week, and a week.
    const added = (age: number) => db.run('update passkey set createdAt = ?', [new Date(Date.now() - age).toISOString()])
    added(7 * DAY - MINUTE)
    await visitor.usePasskey(theirs)
    expect(await visitor.accounts.recentPasskey()).toEqual({ recent: false, code: PASSKEY_CODES.tooNew })
    added(7 * DAY)
    await visitor.usePasskey(theirs)
    expect(await visitor.accounts.recentPasskey()).toEqual({ recent: true })
  })

  test('a device that didn’t check the person', async () => {
    const { browser, ana } = await setup()
    const phone = await ana()
    const me = browser()
    await me.usePasskey(phone, false)
    await nothingWorks(me, PASSKEY_CODES.notChecked)
  })

  test('a passkey with no date', async () => {
    const { browser, ana, db } = await setup()
    const phone = await ana()
    db.run('update passkey set createdAt = null')
    const me = browser()
    await me.usePasskey(phone)
    await nothingWorks(me, PASSKEY_CODES.tooNew)
  })

  test('the passkey of another account', async () => {
    const { browser, ana, db } = await setup()
    await ana()
    const bob = browser()
    await bob.accounts.signUp({ username: 'bob', password: 'another long password' })
    await bob.http('/sign-in/username', { username: 'bob', password: 'another long password' })
    const his = await device()
    await bob.addPasskey(his)
    await bob.usePasskey(his)
    expect(await bob.accounts.newPassword({ newPassword: NEW })).toEqual({ ok: true })
    // Ana's password is as it was.
    expect(await browser().signIn(OLD)).toBe(200)
    expect(db.query<{ n: number }, []>('select count(*) as n from user').get()?.n).toBe(2)
  })

  test('the app’s Bearer token follows the same rules, whatever cookie comes with it', async () => {
    const { browser, ana, auth, users } = await setup()
    const phone = await ana()
    const post = (path: string, headers: Record<string, string>, body: unknown = {}) =>
      auth.handler(
        new Request(`${SITE}/api/auth${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: SITE, ...headers },
          body: JSON.stringify(body),
        }),
      )
    const older = await post('/sign-in/username', {}, { username: 'ana', password: OLD })
    const signed = older.headers.get('set-auth-token') ?? ''
    expect(signed).toContain('.')
    const bob = browser()
    await bob.accounts.signUp({ username: 'bob', password: 'another long password' })
    await bob.http('/sign-in/username', { username: 'bob', password: 'another long password' })
    const his = await device()
    await bob.addPasskey(his)
    await bob.usePasskey(his)
    expect(await bob.accounts.recentPasskey()).toEqual({ recent: true })
    for (const token of [signed, decodeURIComponent(signed), signed.split('.')[0]!])
      for (const cookie of ['', bob.cookie()]) {
        const headers = { authorization: `Bearer ${token}`, ...(cookie ? { cookie } : {}) }
        expect((await post('/delete-user', headers)).status).toBe(401)
        expect((await post('/passkey/new-password', headers, { newPassword: NEW })).status).toBe(401)
        expect(auth.api.deleteUser({ body: {}, headers: new Headers(headers) })).rejects.toThrow()
      }
    expect(users()).toBe(2)
    // The app itself, right after its own passkey sign-in, may.
    const app = browser()
    await app.usePasskey(phone)
    expect((await post('/delete-user', { authorization: `Bearer ${app.token()}` })).status).toBe(200)
    expect(users()).toBe(1)
  })

  test('the password stays on the account; disconnecting Google takes a recent sign-in', async () => {
    const { browser, ana, db } = await setup()
    await ana()
    const visitor = browser()
    await visitor.signIn()
    db.run("insert into account (id, accountId, providerId, userId, createdAt, updatedAt) select 'g', 'sub', 'google', id, 0, 0 from user")
    const { id } = db.query<{ id: string }, []>("select id from account where providerId = 'credential'").get()!
    expect(await visitor.http('/unlink-account', { accountId: id })).toMatchObject({
      status: 400,
      body: { code: 'PASSWORD_CANNOT_BE_REMOVED' },
    })
    expect(await browser().signIn(OLD)).toBe(200)
    db.run('update session set createdAt = ?', [new Date(Date.now() - 6 * MINUTE).toISOString()])
    expect(await visitor.http('/unlink-account', { accountId: 'g' })).toMatchObject({ status: 401, body: { code: 'REAUTH_REQUIRED' } })
    db.run('update session set createdAt = ?', [new Date(Date.now() - 4 * MINUTE).toISOString()])
    expect((await visitor.http('/unlink-account', { accountId: 'g' })).status).toBe(200)
  })

  test('removing a passkey takes a recent sign-in, through both doors', async () => {
    const { browser, ana, db } = await setup()
    const phone = await ana()
    const me = browser()
    await me.signIn()
    const rows = () => me.accounts.passkeys()
    const [old] = await rows()
    const spare = await device()
    await me.addPasskey(spare)
    const ids = async () => (await rows()).map((row) => row.id)
    const added = (await ids()).find((id) => id !== old!.id)!
    const doors = [
      (from: typeof me, id: string) => from.accounts.removePasskey(id).then((answer) => (answer.ok ? 'ok' : answer.code)),
      (from: typeof me, id: string) =>
        from.http('/passkey/delete-passkey', { id }).then(({ status, body }) => (status === 200 ? 'ok' : body?.code)),
    ]
    const signedIn = (minutes: number) =>
      db.run('update session set createdAt = ?', [new Date(Date.now() - minutes * MINUTE).toISOString()])

    signedIn(6)
    for (const remove of doors) expect(await remove(me, old!.id)).toBe('REAUTH_REQUIRED')
    // A passkey that was only just added isn't enough
    const other = browser()
    await other.usePasskey(spare)
    for (const remove of doors) expect(await remove(other, old!.id)).toBe('REAUTH_REQUIRED')
    for (const remove of doors) expect(await remove(browser(), old!.id)).toBe('UNAUTHORIZED')
    expect(await ids()).toHaveLength(2)

    // Moments after the password, or after a passkey that has been there
    signedIn(4)
    expect(await doors[1]!(me, added)).toBe('ok')
    const owner = browser()
    await owner.usePasskey(phone)
    signedIn(6)
    // Somebody else's stays theirs
    const bob = browser()
    await bob.accounts.signUp({ username: 'bob', password: 'another long password' })
    await bob.http('/sign-in/username', { username: 'bob', password: 'another long password' })
    expect((await bob.accounts.removePasskey(old!.id)).ok).toBe(false)
    expect(await doors[0]!(owner, old!.id)).toBe('ok')
    expect(await ids()).toHaveLength(0)
  })

  test('a passkey identifier is registered once', async () => {
    const { browser, ana, db } = await setup()
    const phone = await ana()
    const visitor = browser()
    await visitor.signIn()
    const bob = browser()
    await bob.accounts.signUp({ username: 'bob', password: 'another long password' })
    await bob.http('/sign-in/username', { username: 'bob', password: 'another long password' })
    const copy = await device(phone.id)
    for (const from of [visitor, bob])
      for (const named of [phone.id, 'c29tZXRoaW5nLWVsc2U']) {
        const { body } = await from.http('/passkey/generate-register-options')
        expect(await from.http('/passkey/verify-registration', { response: copy.make(String(body?.challenge), named) })).toMatchObject({
          status: 400,
          body: { code: named === phone.id ? 'PASSKEY_ALREADY_ADDED' : 'PASSKEY_NOT_READ' },
        })
      }
    const owner = browser()
    await owner.usePasskey(phone)
    expect(await owner.accounts.recentPasskey()).toEqual({ recent: true })
    // Two rows with one identifier: neither counts.
    const columns = 'name, publicKey, userId, credentialID, counter, deviceType, backedUp, transports, createdAt, aaguid'
    db.run(`insert into passkey (id, ${columns}) select 'copy', ${columns} from passkey`)
    const me = browser()
    await me.usePasskey(phone)
    await nothingWorks(me, PASSKEY_CODES.tooNew)
  })

  test('an app’s own hooks: one that reads the session first, one that keeps sessions', async () => {
    const reads = await setup({
      hooks: { before: createAuthMiddleware(async (ctx) => void (await getSessionFromCtx(ctx))) },
    })
    await reads.ana()
    const older = await reads.auth.api.signInUsername({ body: { username: 'ana', password: OLD } })
    const bob = reads.browser()
    await bob.accounts.signUp({ username: 'bob', password: 'another long password' })
    await bob.http('/sign-in/username', { username: 'bob', password: 'another long password' })
    const his = await device()
    await bob.addPasskey(his)
    await bob.usePasskey(his)
    const answer = await reads.auth.handler(
      new Request(`${SITE}/api/auth/delete-user`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE, cookie: bob.cookie(), authorization: `Bearer ${older?.token}` },
        body: '{}',
      }),
    )
    expect(answer.status).toBe(401)
    expect(reads.users()).toBe(2)

    const keeps = await setup({ databaseHooks: { session: { delete: { before: async () => false } } } })
    const phone = await keeps.ana()
    await keeps.browser().signIn()
    const me = keeps.browser()
    await me.usePasskey(phone)
    expect(await me.accounts.newPassword({ newPassword: NEW })).toEqual({ ok: true })
  })

  test('more sessions than one page of them: all end', async () => {
    const { browser, ana, db } = await setup()
    const phone = await ana()
    const later = new Date(Date.now() + DAY).toISOString()
    for (let i = 0; i < 250; i++)
      db.run('insert into session (id, token, userId, expiresAt, createdAt, updatedAt) select ?, ?, id, ?, ?, ? from user', [
        `s${i}`,
        `t${i}`,
        later,
        later,
        later,
      ])
    const me = browser()
    await me.usePasskey(phone)
    expect(await me.accounts.newPassword({ newPassword: NEW })).toEqual({ ok: true })
    expect(db.query<{ n: number }, []>('select count(*) as n from session').get()?.n).toBe(1)
  })

  test('an account without a password, and a passkey added a moment ago', async () => {
    const { browser, ana, db, users } = await setup()
    await ana()
    const visitor = browser()
    await visitor.signIn()
    db.run("delete from account where providerId = 'credential'")
    db.run('update session set createdAt = ?', [new Date(Date.now() - 60 * MINUTE).toISOString()])
    const theirs = await device()
    await visitor.addPasskey(theirs, { createSession: true })
    expect(await visitor.accounts.deleteOwnAccount({})).toEqual(refused('REAUTH_REQUIRED'))
    await visitor.usePasskey(theirs)
    expect(await visitor.accounts.deleteOwnAccount({})).toEqual(refused('REAUTH_REQUIRED'))
    expect(users()).toBe(1)
  })

  test('a sign-in that can’t be noted is no sign-in', async () => {
    let broken = false
    const { browser, ana, db } = await setup({
      databaseHooks: {
        verification: {
          create: {
            before: async ({ identifier }: { identifier: string }) => {
              if (broken && identifier.startsWith('passkey-sign-in:')) throw new Error('disk full')
            },
          },
        },
      },
    })
    const phone = await ana()
    const me = browser()
    broken = true
    const { body } = await me.http('/passkey/generate-authenticate-options')
    expect((await me.http('/passkey/verify-authentication', { response: await phone.sign(String(body?.challenge)) })).status).toBe(500)
    expect(await me.accounts.viewer({ fresh: true })).toBeNull()
    expect(db.query('select 1 from session').all()).toHaveLength(0)
    broken = false
    await me.usePasskey(phone)
    expect(await me.accounts.recentPasskey()).toEqual({ recent: true })
  })

  test('a note an app’s own hook refuses is no sign-in either, and no cookie stays', async () => {
    let kept = true
    const { browser, ana, db, auth } = await setup({
      databaseHooks: {
        verification: {
          create: {
            before: async ({ identifier }: { identifier: string }) => (kept ? undefined : !identifier.startsWith('passkey-sign-in:')),
          },
        },
      },
    })
    const phone = await ana()
    const me = browser()
    const { body } = await me.http('/passkey/generate-authenticate-options')
    const response = await phone.sign(String(body?.challenge))
    kept = false
    const answer = await auth.handler(
      new Request(`${SITE}/api/auth/passkey/verify-authentication`, {
        method: 'POST',
        headers: { origin: SITE, cookie: me.cookie(), 'content-type': 'application/json' },
        body: JSON.stringify({ response }),
      }),
    )
    expect(answer.status).toBe(500)
    expect(db.query('select 1 from session').all()).toHaveLength(0)
    // What a browser keeps: the last word on each cookie
    const last = new Map(answer.headers.getSetCookie().map((cookie) => [cookie.split('=')[0], cookie]))
    for (const [name, cookie] of last) if (name?.includes('session')) expect(cookie).toContain('Max-Age=0')
    // Better Auth still names the token beside its error: it opens nothing
    const token = answer.headers.get('set-auth-token') ?? 'none'
    expect(await auth.api.getSession({ headers: new Headers({ origin: SITE, authorization: `Bearer ${token}` }) })).toBeNull()
  })

  test('an account without a password, looked at by an admin (impersonation)', async () => {
    const { browser, ana, db, users } = await setup()
    await ana()
    const admin = browser()
    await admin.signIn()
    db.run("delete from account where providerId = 'credential'")
    db.run("update session set impersonatedBy = 'an-admin', createdAt = ?", [new Date().toISOString()])
    expect(await admin.http('/delete-user', {})).toMatchObject({ status: 401, body: { code: 'REAUTH_REQUIRED' } })
    expect(users()).toBe(1)
  })

  test('an account without a password: its own rule, now on /delete-user too', async () => {
    const { browser, ana, db } = await setup()
    const phone = await ana()
    db.run("delete from account where providerId = 'credential'")
    const me = browser()
    await me.usePasskey(phone)
    expect(await me.accounts.newPassword({ newPassword: NEW })).toEqual(refused('CREDENTIAL_ACCOUNT_NOT_FOUND'))
    // As with any other sign-in (Google): no note.
    db.run('delete from verification')
    db.run('update session set createdAt = ?', [new Date(Date.now() - 6 * MINUTE).toISOString()])
    expect(await me.http('/delete-user', {})).toMatchObject({ status: 401, body: { code: 'REAUTH_REQUIRED' } })
    db.run('update session set createdAt = ?', [new Date(Date.now() - 4 * MINUTE).toISOString()])
    expect((await me.http('/delete-user', {})).status).toBe(200)
  })
})

test.each(['the note', 'the sweep'] as const)(
  'when the database fails at %s, the log says why, without the query’s values',
  async (what) => {
    const { auth, browser, ana } = await setup()
    const phone = await ana()
    const { adapter, internalAdapter } = await auth.$context
    const fails = () => Promise.reject(new DrizzleQueryError('a query on "verification"', ['maria@example.com'], new Error('disk full')))
    const me = browser()
    const { body } = await me.http('/passkey/generate-authenticate-options')
    const response = await phone.sign(String(body?.challenge))
    if (what === 'the note') internalAdapter.createVerificationValue = fails
    else adapter.deleteMany = fails
    const log = spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await me.http('/passkey/verify-authentication', { response })).status).toBe(what === 'the note' ? 500 : 200)
      const said = inspect(log.mock.calls, { depth: 9 })
      expect(said).toContain(what === 'the note' ? 'sign-in not noted' : 'expired rows not swept')
      expect(said).toContain('disk full')
      expect(said).not.toContain('maria@example.com')
    } finally {
      log.mockRestore()
    }
  },
)
