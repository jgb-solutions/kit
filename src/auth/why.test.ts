import { expect, test } from 'bun:test'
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
