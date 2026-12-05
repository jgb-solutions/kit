/**
 * Passwords hashed with Bun's built-in argon2id, for apps that run on Bun (not on Cloudflare Workers,
 * which keep Better Auth's scrypt). A hash is only ever checked by the host that made it.
 *
 *   import { argon2idHasher } from '@jgb-solutions/kit/auth/bun'
 *   standardAuthOptions({ …, password: argon2idHasher() })
 */
import type { PasswordHasher } from '../auth'

/**
 * The part of Bun's global this module uses, declared here so the published types don't need
 * `@types/bun` (this module still only runs on Bun).
 */
declare const Bun: {
  password: {
    hash(password: string, options: { algorithm: 'argon2id'; memoryCost?: number; timeCost?: number }): Promise<string>
    verify(password: string, hash: string): Promise<boolean>
  }
}

/**
 * Bun.password with argon2id, Bun's default cost unless one is given. The settings are stored in each
 * hash, so changing them never breaks existing passwords.
 *
 * An app moving to argon2id keeps its older hashes working with `fallbackVerify`: hashes that aren't
 * argon2 are checked by it (Better Auth's scrypt: `verifyPassword` from `better-auth/crypto`), new
 * passwords are argon2id.
 */
export function argon2idHasher(
  options: {
    memoryCost?: number
    timeCost?: number
    fallbackVerify?: (input: { hash: string; password: string }) => Promise<boolean>
    /**
     * At most this many hashes or checks at once; the rest wait their turn, in order. Each argon2id
     * run holds `memoryCost` KiB, so a burst of sign-ins on a small server can't add up in memory.
     * No limit when left out.
     */
    concurrency?: number
  } = {},
): PasswordHasher {
  const { fallbackVerify, concurrency, ...cost } = options
  const algorithm = { algorithm: 'argon2id' as const, ...cost }
  // Past 100 waiting per running hash, refuse at once (an error, a failed sign-in) rather than queue without end.
  const run = concurrency === undefined ? <T>(task: () => Promise<T>) => task() : concurrencyLimit(concurrency, concurrency * 100)
  return {
    hash: (password) => run(() => Bun.password.hash(password, algorithm)),
    verify: ({ hash, password }) =>
      run(() => {
        if (fallbackVerify && !hash.startsWith('$argon2')) return fallbackVerify({ hash, password }).catch(() => false)
        return Bun.password.verify(password, hash).catch(() => false)
      }),
  }
}

/**
 * Runs at most `limit` tasks at once; the rest wait in order. A finished task hands its place
 * straight to the next one waiting, so a newcomer can never slip past the limit in between. Past
 * `maxQueue` waiting tasks, a new one is refused at once (it throws) instead of piling up in memory.
 */
export function concurrencyLimit(limit: number, maxQueue = Infinity): <T>(task: () => Promise<T>) => Promise<T> {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('concurrency must be a whole number of at least 1')
  let running = 0
  const waiting: (() => void)[] = []
  return async (task) => {
    if (running < limit) running++
    else if (waiting.length >= maxQueue) throw new Error('concurrency limit: the queue is full')
    else await new Promise<void>((resolve) => waiting.push(resolve))
    try {
      return await task()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else running--
    }
  }
}
