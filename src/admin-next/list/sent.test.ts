import { expect, test } from 'bun:test'
import { createSentSearches } from './sent'

test('answers to the field’s own searches are known, also late and one after the other', () => {
  const sent = createSentSearches()
  sent.add('an')
  sent.add('ana lo')
  expect(sent.next('')).toBe('ana lo')
  expect([sent.answered('an'), sent.answered('ana lo')]).toEqual([true, true])
  // Answered once: the same search later is Back.
  expect(sent.next('ana lo')).toBe('ana lo')
  expect(sent.answered('an')).toBe(false)
})

test('an answer that skips one, and a change from elsewhere, leave nothing waiting', () => {
  const sent = createSentSearches()
  sent.add('an')
  sent.add('ana')
  expect(sent.answered('ana')).toBe(true)
  expect(sent.answered('an')).toBe(false)
  sent.add('bo')
  expect(sent.answered('from a link')).toBe(false)
  expect(sent.answered('bo')).toBe(false)
})

test('a search that is never answered is forgotten', () => {
  let time = 0
  const sent = createSentSearches(() => time)
  sent.add('an')
  time = 30_000
  expect(sent.next('')).toBe('')
  expect(sent.answered('an')).toBe(false)
})
