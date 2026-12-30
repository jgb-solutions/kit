import { expect, test } from 'bun:test'
import { DrizzleQueryError } from 'drizzle-orm'
import { why } from './why'

test('what an operator needs of a failed call, and never the command on it', () => {
  const command = { name: 'auth', args: ['a password'] }
  const refused = Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED', command })
  expect(why(refused)).toBe('Error (ECONNREFUSED): connect refused')
  expect(why(new TypeError('fetch failed', { cause: refused }))).toBe(
    'TypeError: fetch failed, because of Error (ECONNREFUSED): connect refused',
  )
  expect(why({ message: 'busy', code: 'BUSY', command })).toBe('an error (BUSY): busy')
  expect(why({ command })).toBe('an error: no message')
  expect([why('gone'), why(null), why(undefined), why(7)]).toEqual(['gone', 'a thrown null', 'a thrown undefined', 'a thrown number'])
})

test('a failed query, without the values it was asked with', () => {
  const values = ['maria@example.com', 'a-password-hash']
  const cause = Object.assign(new Error("bad JSON path: 'maria@example.com'"), { code: 'SQLITE_ERROR' })
  const failed = new DrizzleQueryError('insert into "user" values (?, ?)', values, cause)
  const said = 'Error: Failed query: insert into "user" values (?, ?)'
  expect(why(failed)).toBe(`${said}, because of Error (SQLITE_ERROR): bad JSON path: '…'`)
  // Hung on another error, or copied without its fields
  expect(why(new Error('no count', { cause: failed }))).toBe(`Error: no count, because of ${said}`)
  expect(why(new Error(failed.message))).toBe(said)
})
