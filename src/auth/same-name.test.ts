import { expect, test } from 'bun:test'
import type { AuthContext } from 'better-auth'
import { givenUsername, sameNameAtOnce } from './same-name'

type Adapter = AuthContext['adapter']
const refused = new Error('UNIQUE constraint failed')

/** A sign-up on a played database that refuses every insert. */
async function signUp(
  data: object,
  { isTaken = async () => true, model = 'user' }: { isTaken?: () => Promise<boolean>; model?: string } = {},
) {
  let inserts = 0
  const adapter = {
    create: async () => {
      inserts += 1
      throw refused
    },
    transaction: async (work: (each: unknown) => Promise<unknown>) => work(adapter),
  }
  sameNameAtOnce(isTaken).init({ adapter: adapter as unknown as Adapter } as AuthContext)
  const error = await adapter.transaction((each) => (each as Adapter).create({ model, data })).catch((thrown: unknown) => thrown)
  return { inserts, same: error === refused }
}

test('a name we gave is tried six times at most, and then the error is the same', async () => {
  expect(await signUp(givenUsername('ana', '/callback/:id'))).toEqual({ inserts: 6, same: true })
})

test('once only: a name somebody chose, an email sign-up, another table, a name that is still free, and nobody to say so', async () => {
  const once = { inserts: 1, same: true }
  const given = givenUsername('ana', '/callback/:id')
  expect(await signUp({ username: 'ana', displayUsername: 'ana' })).toEqual(once)
  expect(await signUp(givenUsername('ana', '/sign-up/email'))).toEqual(once)
  expect(await signUp(given, { model: 'account' })).toEqual(once)
  expect(await signUp(given, { isTaken: async () => false })).toEqual(once)
  expect(await signUp(given, { isTaken: () => Promise.reject(new Error('down')) })).toEqual(once)
})
