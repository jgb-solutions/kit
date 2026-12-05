import { expect, test } from 'bun:test'
import { argon2idHasher, concurrencyLimit } from './bun'

test('argon2id hashes and verifies; a bad hash is a wrong password, not a crash', async () => {
  const hasher = argon2idHasher({ memoryCost: 4096, timeCost: 1 })
  const hash = await hasher.hash('correct horse battery')
  expect(hash.startsWith('$argon2id$')).toBe(true)
  expect(await hasher.verify({ hash, password: 'correct horse battery' })).toBe(true)
  expect(await hasher.verify({ hash, password: 'wrong' })).toBe(false)
  expect(await hasher.verify({ hash: 'not-a-hash', password: 'x' })).toBe(false)
})

test('fallbackVerify checks older hashes; new passwords are argon2id', async () => {
  const { hashPassword, verifyPassword } = await import('better-auth/crypto')
  const old = await hashPassword('correct horse battery')
  const hasher = argon2idHasher({ memoryCost: 4096, timeCost: 1, fallbackVerify: verifyPassword })
  expect(old.startsWith('$argon2')).toBe(false)
  expect(await hasher.verify({ hash: old, password: 'correct horse battery' })).toBe(true)
  expect(await hasher.verify({ hash: old, password: 'wrong password' })).toBe(false)
  expect((await hasher.hash('new password here')).startsWith('$argon2id$')).toBe(true)
})

test('concurrencyLimit runs at most `limit` tasks at once, in order, even with newcomers arriving', async () => {
  const run = concurrencyLimit(2)
  let active = 0
  let peak = 0
  const order: number[] = []
  const task = (id: number) => async () => {
    active++
    peak = Math.max(peak, active)
    await Bun.sleep(5)
    order.push(id)
    active--
    return id
  }
  const first = [1, 2, 3, 4].map((id) => run(task(id)))
  await Bun.sleep(6)
  const later = [5, 6].map((id) => run(task(id)))
  expect(await Promise.all([...first, ...later])).toEqual([1, 2, 3, 4, 5, 6])
  expect(peak).toBe(2)
  expect(order.slice(0, 2).sort()).toEqual([1, 2])
  expect(() => concurrencyLimit(0)).toThrow(RangeError)
})

test('a failing task frees its place', async () => {
  const run = concurrencyLimit(1)
  await expect(run(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
  expect(await run(async () => 'next')).toBe('next')
})

test('argon2idHasher with a concurrency limit still hashes and verifies', async () => {
  const hasher = argon2idHasher({ memoryCost: 4096, timeCost: 1, concurrency: 1 })
  const hashes = await Promise.all(['one long password', 'two long password'].map((p) => hasher.hash(p)))
  expect(await hasher.verify({ hash: hashes[1] ?? '', password: 'two long password' })).toBe(true)
})

test('past maxQueue waiting tasks, a new one is refused at once', async () => {
  const run = concurrencyLimit(1, 1)
  let release = () => {}
  const first = run(() => new Promise<void>((resolve) => (release = resolve)))
  const second = run(async () => 'second')
  await expect(run(async () => 'third')).rejects.toThrow('queue is full')
  release()
  await first
  expect(await second).toBe('second')
})
